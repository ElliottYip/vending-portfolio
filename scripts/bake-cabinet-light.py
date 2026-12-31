# Bakes the light inside the machine's cabinet with Blender's Cycles.
#
#   (needs Blender 4 or newer; not needed to use the template, only to change where cans stand)
#   blender -b -P scripts/bake-cabinet-light.py -- [--out DIR] [--work DIR] [--samples N] [--reference-only]
#
# The site no longer lights the shelves with point lights. The light that the
# lamps you can see in the cabinet throw on the cans, the shelves and the walls
# is worked out here, once, and stored in three small pictures that the site
# adds up at run time (src/three/cabinet-light.ts):
#
#   cans.png    what falls on each of the 16 cans, unrolled: 4 x 4 cells
#   walls.png   what falls on the back wall and shelf fronts, the shelf tops and floor, the two side walls
#   env.png     what a can on each of the four shelves sees around it, for reflections
#
# In each picture the three colour channels are three groups of lamps, so the
# site can dim one without the others:
#
#   red    the three tubes that burn steadily
#   green  the fourth tube, the one that flickers
#   blue   the strips: one down each side of the window, one under each shelf
#
# The cabinet is rebuilt here from its measurements rather than read from
# machine.glb: boxes for the shelves and walls, cylinders for the tubes, a
# turned profile for the cans. The measurements are those of the source model
# made 12 cm narrower, with everything inside the window moved back by DEEPER, as machine.ts does.
# cabinet-light.json, written next to the pictures, tells the site how places
# in the cabinet map onto them, so that file and this one cannot disagree.
#
# A can's light depends on where it stands, not on which project it is: every
# one of the 16 places has a can in it here. Run this again only when the
# places change (more than 16 published projects, another pitch, another depth).
#
# Axes: the site's x is to the right, y up, z towards the viewer. Blender's are
# x right, y away from the viewer, z up. `P` converts.

import json
import math
import os
import sys

import bpy
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def option(name, default):
    return argv[argv.index(name) + 1] if name in argv else default


HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(option('--out', os.path.join(HERE, '..', 'src', 'three', 'light')))
WORK = os.path.abspath(option('--work', os.path.join(OUT, '..', '..', '..', '.bake')))
SAMPLES = int(option('--samples', '1024'))
REFERENCE_ONLY = '--reference-only' in argv
os.makedirs(OUT, exist_ok=True)
os.makedirs(WORK, exist_ok=True)

# ---- the cabinet, in metres, in the site's axes (src/three/machine.ts) ----
DEEPER = 0.088
ROW_Y = [1.426, 1.189, 0.953, 0.717]          # centre of a can on each shelf
CENTRE_X = -0.211
PITCH = 0.1232 * 1.12                          # four cans to a shelf
COLS = 4
CAN_Z = -0.083 - DEEPER
CAN_HALF = 0.0725
X0, X1 = -0.565, 0.145                         # the window opening
Y0, Y1 = 0.55, 1.625
Z_BACK = -0.141 - DEEPER                       # face of the back wall
Z_FRONT = 0.0                                  # the glass
WALL_L, WALL_R = -0.562, 0.140                 # inner faces of the side walls
CEILING, FLOOR = 1.619, 0.558
SHELF_TOP = [1.353, 1.117, 0.881, 0.645]
SHELF = {'x': (-0.533, 0.111), 'thick': 0.024, 'z': (-0.138 - DEEPER, -0.012 - DEEPER)}
TUBE_R = 0.008
# The four tubes and the two side strips hang where the source model has them,
# behind the glass and in front of the cans: they did not go back with the
# shelves. So they light the labels from in front, as the lamps in a real
# machine's door do.
TUBES = [  # x from, x to, z, group
    (-0.481, -0.233, -0.039, 'steady'),
    (-0.481, -0.233, -0.102, 'steady'),
    (-0.189, 0.059, -0.039, 'faulty'),            # Fluoro_T8.002
    (-0.189, 0.059, -0.102, 'steady'),
]
TUBE_Y = 1.571
SIDE_STRIP = {'x': [(-0.538, -0.533), (0.110, 0.115)], 'y': (0.616, 1.560), 'z': (-0.050, -0.042)}
SHELF_STRIP = {'x': (-0.499, 0.077), 'z': (-0.093 - DEEPER, -0.081 - DEEPER), 'below': 0.0255}
GROUPS = ['steady', 'faulty', 'strips']

# ---- the pictures ----
CELL = 32                    # one can: CELL wide (once round), CELL high
SIDE_ROWS = 28               # of which this many rows are the side, the rest the lid
WALL = (96, 120)             # back wall and shelf fronts, seen square on
TOPS = (96, 24)              # one shelf top (or the floor), seen from above; five of them
SIDES = (24, 120)            # one side wall; two of them
ENV = (96, 48)               # what one shelf's cans see; four of them
REFERENCE = (540, 696)       # the comparison picture


def P(x, y, z):
    return (x, -z, y)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.sample_clamp_indirect = 0
    world = bpy.data.worlds.new('Night')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.0
    scene.world = world
    return scene


def material(name, colour, roughness=0.6, metallic=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = roughness
    b.inputs['Metallic'].default_value = metallic
    return m


def emitter(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    nodes.clear()
    e = nodes.new('ShaderNodeEmission')
    o = nodes.new('ShaderNodeOutputMaterial')
    m.node_tree.links.new(e.outputs['Emission'], o.inputs['Surface'])
    e.inputs['Color'].default_value = (1, 1, 1, 1)
    return m


def mesh_object(name, verts, faces, mat, uvs=None):
    """`uvs`: one (u, v) per corner of each face, in face order."""
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    if uvs is not None:
        layer = me.uv_layers.new(name='bake')
        flat = [c for face in uvs for uv in face for c in uv]
        layer.data.foreach_set('uv', flat)
    ob = bpy.data.objects.new(name, me)
    ob.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def box(name, x, y, z, mat):
    xs, ys, zs = sorted(x), sorted(y), sorted(z)
    v = [P(a, b, c) for a in xs for b in ys for c in zs]
    # corners: index = 4*ix + 2*iy + iz
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    ob = mesh_object(name, v, f, mat)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    ob.select_set(False)
    return ob


def quad(name, corners, mat, uv):
    """A rectangle given by four corners in the site's axes, anticlockwise seen from its lit side."""
    return mesh_object(name, [P(*c) for c in corners], [(0, 1, 2, 3)], mat, [uv])


# The outside of a can from its foot to the top of its rim: radius, height above its centre.
CAN_PROFILE = [
    (0.0273, -0.0725), (0.0283, -0.0724), (0.02895, -0.0716), (0.0290, -0.0704), (0.03015, -0.0684),
    (0.0341, -0.06545), (0.0356, -0.0637), (0.0361, -0.0613), (0.0364, -0.0570), (0.0368, -0.0560),
    (0.0368, 0.0540), (0.0364, 0.0550), (0.0361, 0.0575), (0.0352, 0.0612), (0.0330, 0.0642),
    (0.0303, 0.0665), (0.0294, 0.0684), (0.0299, 0.0705), (0.0306, 0.0718), (0.0296, 0.0725),
]
LID = (0.0285, 0.0700)        # radius and height of the lid inside the rim
SEGMENTS = 48


def can(name, cx, cy, cz, cell, mat, closing):
    """One can. `cell` is its (column, row) in cans.png. Once round the can is one cell wide, seam at the back."""
    col, row = cell
    u0, v0 = col / COLS, (len(ROW_Y) - 1 - row) / len(ROW_Y)
    du, dv = 1 / COLS, 1 / len(ROW_Y)
    side = SIDE_ROWS / CELL
    verts, faces, uvs = [], [], []
    ring = SEGMENTS + 1                      # the seam's points are doubled, so the unrolled side is a plain grid
    for r, h in CAN_PROFILE:
        for s in range(ring):
            a = -math.pi + 2 * math.pi * s / SEGMENTS      # angle from the front (+z), seam at the back
            verts.append(P(cx + r * math.sin(a), cy + h, cz + r * math.cos(a)))
    uv = lambda s, k: (u0 + du * s / SEGMENTS, v0 + dv * side * (CAN_PROFILE[k][1] + CAN_HALF) / (2 * CAN_HALF))
    for k in range(len(CAN_PROFILE) - 1):
        for s in range(SEGMENTS):
            a, b = k * ring + s, k * ring + s + 1
            faces.append((a, b, b + ring, a + ring))
            uvs.append([uv(s, k), uv(s + 1, k), uv(s + 1, k + 1), uv(s, k + 1)])
    # The lid, laid out as a strip above the side: its outer ring, which is what
    # the strip records, and the middle, which only closes the can.
    base = len(verts)
    for part in (1.0, 0.45):
        for s in range(ring):
            a = -math.pi + 2 * math.pi * s / SEGMENTS
            verts.append(P(cx + LID[0] * part * math.sin(a), cy + LID[1], cz + LID[0] * part * math.cos(a)))
    middle = len(verts)
    verts.append(P(cx, cy + LID[1], cz))
    for s in range(SEGMENTS):
        faces.append((base + ring + s, base + ring + s + 1, middle))
        uvs.append([(u0, v0), (u0, v0), (u0, v0)])
    for s in range(SEGMENTS):
        a, b = base + s, base + s + 1
        faces.append((a, b, b + ring, a + ring))
        lo, hi = v0 + dv * side, v0 + dv
        uvs.append([(u0 + du * s / SEGMENTS, lo), (u0 + du * (s + 1) / SEGMENTS, lo), (u0 + du * (s + 1) / SEGMENTS, hi), (u0 + du * s / SEGMENTS, hi)])
    # The underside, so no light leaks up through the foot.
    foot = len(verts)
    for s in range(ring):
        a = -math.pi + 2 * math.pi * s / SEGMENTS
        verts.append(P(cx + CAN_PROFILE[0][0] * math.sin(a), cy - CAN_HALF, cz + CAN_PROFILE[0][0] * math.cos(a)))
    centre = len(verts)
    verts.append(P(cx, cy - CAN_HALF, cz))
    for s in range(SEGMENTS):
        faces.append((foot + s + 1, foot + s, centre))
        uvs.append([(u0, v0), (u0, v0), (u0, v0)])
    ob = mesh_object(name, verts, faces, mat, uvs)
    # The faces that only close the can are baked into a picture that is thrown away.
    ob.data.materials.append(closing)
    for p, uv in zip(ob.data.polygons, uvs):
        p.use_smooth = True
        if len(uv) == 3:
            p.material_index = 1
    return ob


def slot_x(col):
    return CENTRE_X + (col - (COLS - 1) / 2) * PITCH


def build():
    scene = reset()
    lining = material('Lining', (0.02, 0.035, 0.06), 0.5)            # back wall: blue-black
    graphite = material('Graphite', (0.06, 0.065, 0.07), 0.45)        # side walls, ceiling, floor
    steel = material('Steel', (0.10, 0.11, 0.13), 0.45)               # shelves
    paint = material('Can', (0.55, 0.52, 0.46), 0.4)                  # a can of middling colour
    closing = material('Can_closing', (0.55, 0.52, 0.46), 0.4)
    lamps = {g: emitter(f'Lamp_{g}') for g in GROUPS}
    receivers = {'cans': [], 'wall': [], 'fronts': [], 'tops': [], 'sides': []}

    fu = lambda x: (x - X0) / (X1 - X0)
    fv = lambda y: (y - Y0) / (Y1 - Y0)
    fz = lambda z: (z - Z_BACK) / (Z_FRONT - Z_BACK)

    # Back wall, facing the viewer.
    receivers['wall'].append(quad('Wall', [(X0, Y0, Z_BACK), (X1, Y0, Z_BACK), (X1, Y1, Z_BACK), (X0, Y1, Z_BACK)], lining,
                                  [(0, 0), (1, 0), (1, 1), (0, 1)]))
    # Side walls, facing inwards. Two cells side by side: left wall, right wall; depth runs back to front.
    receivers['sides'].append(quad('Side_L', [(WALL_L, Y0, Z_FRONT), (WALL_L, Y0, Z_BACK), (WALL_L, Y1, Z_BACK), (WALL_L, Y1, Z_FRONT)], graphite,
                                   [(0.5, 0), (0, 0), (0, 1), (0.5, 1)]))
    receivers['sides'].append(quad('Side_R', [(WALL_R, Y0, Z_BACK), (WALL_R, Y0, Z_FRONT), (WALL_R, Y1, Z_FRONT), (WALL_R, Y1, Z_BACK)], graphite,
                                   [(0.5, 0), (1, 0), (1, 1), (0.5, 1)]))
    # Ceiling and floor close the box; the floor is the fifth 'shelf top'.
    quad('Ceiling', [(X0, CEILING, Z_BACK), (X1, CEILING, Z_BACK), (X1, CEILING, Z_FRONT), (X0, CEILING, Z_FRONT)], graphite, [(0, 0)] * 4)
    cells = len(SHELF_TOP) + 1
    tv = lambda k, z: ((cells - 1 - k) + fz(z)) / cells
    receivers['tops'].append(quad('Floor', [(X0, FLOOR, Z_FRONT), (X1, FLOOR, Z_FRONT), (X1, FLOOR, Z_BACK), (X0, FLOOR, Z_BACK)], graphite,
                                  [(0, tv(4, Z_FRONT)), (1, tv(4, Z_FRONT)), (1, tv(4, Z_BACK)), (0, tv(4, Z_BACK))]))
    # Shelves: a slab that casts the shadow, and just clear of it the two faces that are looked at.
    (sx0, sx1), (sz0, sz1) = SHELF['x'], SHELF['z']
    for k, top in enumerate(SHELF_TOP):
        box(f'Shelf_{k}', (sx0, sx1), (top - SHELF['thick'], top), (sz0, sz1), steel)
        e = 0.0004
        receivers['tops'].append(quad(f'Shelf_{k}_top', [(sx0, top + e, sz1), (sx1, top + e, sz1), (sx1, top + e, sz0), (sx0, top + e, sz0)], steel,
                                      [(fu(sx0), tv(k, sz1)), (fu(sx1), tv(k, sz1)), (fu(sx1), tv(k, sz0)), (fu(sx0), tv(k, sz0))]))
        lo = top - SHELF['thick'] - 0.006
        receivers['fronts'].append(quad(f'Shelf_{k}_front', [(sx0, lo, sz1 + e), (sx1, lo, sz1 + e), (sx1, top, sz1 + e), (sx0, top, sz1 + e)], steel,
                                        [(fu(sx0), fv(lo)), (fu(sx1), fv(lo)), (fu(sx1), fv(top)), (fu(sx0), fv(top))]))
    # Cans, one in every place.
    for row, y in enumerate(ROW_Y):
        for col in range(COLS):
            receivers['cans'].append(can(f'Can_{row}_{col}', slot_x(col), y, CAN_Z, (col, row), paint, closing))

    # ---- the lamps ----
    for i, (xa, xb, z, group) in enumerate(TUBES):
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=TUBE_R, depth=xb - xa, location=P((xa + xb) / 2, TUBE_Y, z), rotation=(0, math.pi / 2, 0))
        t = bpy.context.object
        t.name = f'Tube_{i}'
        t.data.materials.append(lamps[group])
    (zs0, zs1), (ys0, ys1) = SIDE_STRIP['z'], SIDE_STRIP['y']
    for i, (xa, xb) in enumerate(SIDE_STRIP['x']):
        box(f'Side_strip_{i}', (xa, xb), (ys0, ys1), (zs0, zs1), lamps['strips'])
    (lx0, lx1), (lz0, lz1) = SHELF_STRIP['x'], SHELF_STRIP['z']
    for k, top in enumerate(SHELF_TOP):
        y = top - SHELF_STRIP['below']
        quad(f'Shelf_strip_{k}', [(lx0, y, lz0), (lx1, y, lz0), (lx1, y, lz1), (lx0, y, lz1)], lamps['strips'], [(0, 0)] * 4)
    return scene, lamps, receivers


def light(lamps, levels):
    for g in GROUPS:
        lamps[g].node_tree.nodes['Emission'].inputs['Strength'].default_value = levels.get(g, 0.0)


def bake(scene, objects, size, name):
    """Light falling on `objects` (colour left out), as a (height, width) array. Unlit texels are NaN."""
    image = bpy.data.images.new(name, size[0], size[1], alpha=True, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    image.generated_color = (0, 0, 0, 0)
    for ob in bpy.context.scene.objects:
        ob.select_set(False)
    spare = bpy.data.images.new(name + '_spare', 8, 8, alpha=True, float_buffer=True)
    for ob in objects:
        for slot, mat in enumerate(ob.data.materials):
            tree = mat.node_tree
            node = tree.nodes.get('BakeTarget') or tree.nodes.new('ShaderNodeTexImage')
            node.name = 'BakeTarget'
            node.image = image if slot == 0 else spare
            tree.nodes.active = node
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    scene.render.bake.use_pass_direct = True
    scene.render.bake.use_pass_indirect = True
    scene.render.bake.use_pass_color = False
    scene.render.bake.margin = 0
    scene.render.bake.use_clear = True
    bpy.ops.object.bake(type='DIFFUSE')
    px = np.empty(size[0] * size[1] * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(size[1], size[0], 4)
    out = px[:, :, :3].mean(axis=2)
    out[px[:, :, 3] < 0.5] = np.nan
    bpy.data.images.remove(image)
    bpy.data.images.remove(spare)
    return out


def spread(a, rounds=64):
    """Fills unlit texels from their lit neighbours, so sampling near an edge finds a value."""
    a = a.copy()
    for _ in range(rounds):
        hole = np.isnan(a)
        if not hole.any():
            break
        total = np.zeros_like(a)
        count = np.zeros_like(a)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            n = np.roll(a, (dy, dx), axis=(0, 1))
            if dy == 1: n[0, :] = np.nan
            if dy == -1: n[-1, :] = np.nan
            if dx == 1: n[:, 0] = np.nan
            if dx == -1: n[:, -1] = np.nan
            ok = ~np.isnan(n)
            total[ok] += n[ok]
            count[ok] += 1
        fill = hole & (count > 0)
        a[fill] = total[fill] / count[fill]
    return np.nan_to_num(a)


def spread_cells(a, cell_w, cell_h):
    """The same, a cell at a time: a can's light must not run into its neighbour's cell."""
    out = np.zeros_like(a)
    for y in range(0, a.shape[0], cell_h):
        for x in range(0, a.shape[1], cell_w):
            out[y:y + cell_h, x:x + cell_w] = spread(a[y:y + cell_h, x:x + cell_w])
    return out


def soften(a, cell_w=None, cell_h=None):
    """A light 3 x 3 blur against sampling noise. Within cells when given, so they stay apart."""
    def one(b):
        p = np.pad(b, 1, mode='edge')
        return (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:] + 4 * p[1:-1, 1:-1]) / 8
    if cell_w is None:
        return one(a)
    out = np.zeros_like(a)
    for y in range(0, a.shape[0], cell_h):
        for x in range(0, a.shape[1], cell_w):
            out[y:y + cell_h, x:x + cell_w] = one(a[y:y + cell_h, x:x + cell_w])
    return out


def save_png(path, channels, scales):
    """Three arrays as one 8-bit picture. Stored as the square root of value / scale: more steps in the dark."""
    h, w = channels[0].shape
    px = np.ones((h, w, 4), dtype=np.float32)
    for i, (c, s) in enumerate(zip(channels, scales)):
        px[:, :, i] = np.sqrt(np.clip(c / s, 0, 1))
    image = bpy.data.images.new(os.path.basename(path), w, h, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(px.ravel())
    image.filepath_raw = path
    image.file_format = 'PNG'
    settings = bpy.context.scene.render.image_settings
    settings.file_format = 'PNG'
    settings.color_mode = 'RGB'
    settings.color_depth = '8'
    settings.compression = 100
    image.save_render(path)
    bpy.data.images.remove(image)


def render_env(scene, row, name):
    """What is all around a can standing mid-shelf, as an equirectangular picture in the site's convention."""
    cam = bpy.data.cameras.new(name)
    cam.type = 'PANO'
    try:
        cam.panorama_type = 'EQUIRECTANGULAR'
    except AttributeError:
        cam.cycles.panorama_type = 'EQUIRECTANGULAR'
    cam.clip_start = 0.001
    ob = bpy.data.objects.new(name, cam)
    scene.collection.objects.link(ob)
    # From the front of a can, which is the side that is looked at.
    ob.location = P(CENTRE_X, ROW_Y[row], CAN_Z + 0.037)
    ob.rotation_euler = (math.pi / 2, 0, 0)      # looking into the cabinet, the site's +y up
    scene.camera = ob
    scene.render.resolution_x, scene.render.resolution_y = ENV
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    scene.render.filepath = os.path.join(WORK, name + '.exr')
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(scene.render.filepath)
    px = np.empty(ENV[0] * ENV[1] * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    bpy.data.images.remove(image)
    bpy.data.objects.remove(ob)
    px = px.reshape(ENV[1], ENV[0], 4)[:, :, :3].mean(axis=2)
    # Blender puts the camera's forward (the site's -z) in the middle; the site's lookup has +x there.
    return np.roll(px, -ENV[0] // 4, axis=1)


def reference(scene, lamps, path, levels):
    """A picture of the whole cabinet from the front, for comparing the site against."""
    light(lamps, levels)
    cam = bpy.data.cameras.new('Reference')
    cam.lens_unit = 'FOV'
    cam.angle = math.radians(26)
    ob = bpy.data.objects.new('Reference', cam)
    scene.collection.objects.link(ob)
    ob.location = P(CENTRE_X, 1.09, 2.7)
    # Looking along the site's -z is Blender's +y: the same turn as the panorama camera.
    ob.rotation_euler = (math.pi / 2, 0, 0)
    scene.camera = ob
    scene.render.resolution_x, scene.render.resolution_y = REFERENCE
    scene.render.resolution_percentage = 100
    scene.cycles.samples = int(option('--reference-samples', '96'))
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'Filmic'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = float(option('--exposure', '1.0'))
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_depth = '8'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(ob)
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = False


def main():
    scene, lamps, receivers = build()
    # The lamps as the site weighs them (POWER in cabinet-light.ts), for the reference picture only.
    reference(scene, lamps, os.path.join(WORK, 'reference.png'), {'steady': 7.5, 'faulty': 7.5, 'strips': 10.0})
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, 'cabinet.blend'))
    if REFERENCE_ONLY:
        return

    cans, walls, env = [], [], []
    for group in GROUPS:
        light(lamps, {group: 1.0})
        c = bake(scene, receivers['cans'], (CELL * COLS, CELL * len(ROW_Y)), f'cans_{group}')
        cans.append(soften(spread_cells(c, CELL, CELL), CELL, CELL))
        wall = bake(scene, receivers['wall'], WALL, f'wall_{group}')
        fronts = bake(scene, receivers['fronts'], WALL, f'fronts_{group}')
        wall = np.where(np.isnan(fronts), wall, fronts)          # the shelf fronts stand before the wall
        tops = bake(scene, receivers['tops'], (TOPS[0], TOPS[1] * (len(SHELF_TOP) + 1)), f'tops_{group}')
        sides = bake(scene, receivers['sides'], (SIDES[0] * 2, SIDES[1]), f'sides_{group}')
        sheet = np.zeros((WALL[1], WALL[0] + TOPS[0] + SIDES[0] * 2), dtype=np.float32)
        sheet[:, :WALL[0]] = soften(soften(spread(wall)))
        sheet[:, WALL[0]:WALL[0] + TOPS[0]] = soften(spread_cells(tops, TOPS[0], TOPS[1]), TOPS[0], TOPS[1])
        sheet[:, WALL[0] + TOPS[0]:] = soften(spread_cells(sides, SIDES[0], SIDES[1]), SIDES[0], SIDES[1])
        walls.append(sheet)
        # Reflections: the cans themselves are left out of what a can sees.
        for ob in receivers['cans']:
            ob.visible_camera = False
        rows = [render_env(scene, row, f'env_{group}_{row}') for row in range(len(ROW_Y))]
        for ob in receivers['cans']:
            ob.visible_camera = True
        env.append(np.concatenate(rows[::-1], axis=0))            # shelf A at the top of the picture

    def scales(channels):
        # A little above the brightest value that is not a stray sample.
        return [float(np.percentile(c, 99.9)) * 1.05 or 1.0 for c in channels]

    info = {
        'groups': GROUPS,
        'encoding': 'value = scale * stored^2',
        'cabinet': {'x': [X0, X1], 'y': [Y0, Y1], 'z': [Z_BACK, Z_FRONT]},
        'cans': {'file': 'cans.png', 'size': [CELL * COLS, CELL * len(ROW_Y)], 'cell': CELL, 'sideRows': SIDE_ROWS, 'columns': COLS, 'rows': len(ROW_Y),
                 'firstX': slot_x(0), 'pitch': PITCH, 'firstY': ROW_Y[0], 'rowPitch': (ROW_Y[0] - ROW_Y[-1]) / (len(ROW_Y) - 1), 'half': CAN_HALF},
        'walls': {'file': 'walls.png', 'size': [WALL[0] + TOPS[0] + SIDES[0] * 2, WALL[1]], 'wall': [0, WALL[0]], 'tops': [WALL[0], TOPS[0]], 'sides': [WALL[0] + TOPS[0], SIDES[0] * 2],
                  'shelfTops': SHELF_TOP + [FLOOR], 'sideWalls': [WALL_L, WALL_R]},
        'env': {'file': 'env.png', 'size': [ENV[0], ENV[1] * len(ROW_Y)], 'rows': len(ROW_Y)},
    }
    for key, channels in (('cans', cans), ('walls', walls), ('env', env)):
        s = scales(channels)
        if key == 'env':
            # Reflections keep the lamps themselves, which are far brighter than anything they light.
            s = [float(c.max()) * 1.0 or 1.0 for c in channels]
        info[key]['scale'] = [round(v, 6) for v in s]
        save_png(os.path.join(OUT, info[key]['file']), channels, s)
        np.save(os.path.join(WORK, key + '.npy'), np.stack(channels))
    with open(os.path.join(OUT, 'cabinet-light.json'), 'w') as f:
        json.dump(info, f, indent=2)
        f.write('\n')
    print('cabinet light baked:', json.dumps({k: info[k]['scale'] for k in ('cans', 'walls', 'env')}))


main()
