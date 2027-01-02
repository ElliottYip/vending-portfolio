# Assets: what each file is and where it comes from

Everything in this repository that is not code, one file at a time. Short version: the 3D models and the baked light were made for this project by its author and are released with it under the MIT licence; the fonts are open fonts under the SIL Open Font License; nothing was taken from a stock library, a game, a film or another website.

## Models

| File | What it is | Where it comes from |
| --- | --- | --- |
| `public/models/machine.glb` | The vending machine: cabinet, glass, shelves, tubes, screen frame, keys, pickup bay, plate. About 0.7 MB, meshes compressed with meshopt. | Built from nothing by the project's author (the copyright holder named in `LICENSE`), with Blender scripts written for it, for the site this template comes from, and exported to glTF. No model, texture or HDRI from anyone else was imported. Released here under the MIT licence. |
| `public/models/can.glb` | One 330 ml can: body, lid, tab. Used for every can. | Same: built from nothing by the author with Blender scripts, nothing imported. MIT. |

Pictures inside `machine.glb` (there are none in `can.glb`):

| Name | Size | What it is | Where it comes from |
| --- | --- | --- | --- |
| `Marquee` | 1852 × 320 | The sign: star mark, your name, "About me". | Drawn by `npm run cans` from `content/site.json` (`scripts/lib/machine-art.mjs`), lettering from Archivo. |
| `Serial` | 1266 × 312 | The small plate under the keys. | Drawn by `npm run cans`, lettering from Inter. |
| `Controls` | 1536 × 112 | PREV, NEXT, DISPENSE over the keys. | Drawn by the same script, Inter. |
| `Index` | 1280 × 512 | The shelf codes A1 to D5. | Drawn by the same script, Inter. |
| `Pickup` | 1024 × 160 | PICK UP on the bay. | Drawn by the same script, Inter. |
| `Vend` | 512 × 160 | VEND on the red key. | Drawn by the same script, Inter. |
| `Keys` | 256 × 256 | A triangle on a cream key. No lettering. | Part of the original model. |

The models carry no author, path or tool-user metadata. `npm run models` (`scripts/compress-models.mjs`) is the script that packs a model this way, should you replace one.

## Baked light

The light inside the cabinet and on the machine's front is not computed in the browser. It was computed once, offline, with Blender's Cycles renderer, from the machine's own measurements, and stored as small pictures the page looks up.

| File | What it is | Where it comes from |
| --- | --- | --- |
| `src/three/light/cans.png` (128 × 128) | The light that reaches each of the sixteen can places. | Written by `scripts/bake-cabinet-light.py` (in this repository), which builds the cabinet from numbers and renders it. No outside input. |
| `src/three/light/walls.png` (240 × 120) | The light on the back panel, shelves and side walls. | Same script. |
| `src/three/light/env.png` (96 × 192) | What a can on each shelf "sees" around it, for reflections in the metal. This is the only environment map; it is a render of the cabinet's own inside, not a photograph or an HDRI. | Same script. |
| `src/three/light/cabinet-light.json` | How the three pictures map onto the cabinet. | Same script. |
| `src/three/light/body.jpg`, `body-light.json` | The light and shadow on the machine's front, seen from where the walk stops. | Rendered with Cycles from `machine.glb` by the author. The script for this one is not included: it depended on files outside this repository. |
| `src/three/relief.json` | The depth of the machine's front (how far each part stands out). | Measured from `machine.glb`. |

The three colour channels of the cabinet pictures are three groups of lamps (steady tubes, the one that flickers, the strips), which is why they look strange opened in an image viewer.

To bake the cabinet light again you need Blender 4 or newer: `blender -b -P scripts/bake-cabinet-light.py`. You only need to if you change where cans stand.

## Sky, sand and the far view

There are no texture files for them. The night sky, stars, dunes, sand ripples and haze are drawn by shader code in `src/three/` from formulas and seeded noise.

## Neon lettering

| File | What it is | Where it comes from |
| --- | --- | --- |
| `src/neon/assets/outlines.json` | The outlines of the neon letters. | Made by `npm run outlines` from `fonts/Archivo-ExpandedBlackItalic.ttf` (OFL). |
| `src/neon/tube-timing.ts` | How the tubes come on and flicker. | Code, not a recording: a seeded generator with a handful of rules. |

## Fonts

All under the SIL Open Font License 1.1. The list, what each is used for and the licence texts: [`fonts/README.md`](../fonts/README.md).

## Sample content

| File | What it is |
| --- | --- |
| `content/site.json`, `content/projects.json` | A made-up person and twelve made-up projects, written for this template. |
| `content/labels/*`, `content/cans/*` | The sample cans, printed by `npm run cans` from those two files by the drawing code in `scripts/lib/can-art.mjs`. The motifs and landscapes are drawn by that code; no clip art. |
| `docs/cover.jpg`, `docs/cans.jpg` | Screenshots of this template. |
| `docs/peel.gif` | A recording of this template in use, with made-up content. |
| `docs/film.jpg` | The closing shot of the film below, taken at 25.6 seconds (the film fades out after it) and scaled to 1600 × 900. The README shows it as the link to the film. |

## The film

`vending-portfolio-film-1080p.mp4` is not in the repository. It is attached to the [1.0.1 release](https://github.com/ElliottYip/vending-portfolio/releases/download/v1.0.1/vending-portfolio-film-1080p.mp4): 29 seconds, 1920 × 1080, about 39 MB.

| Part | Where it comes from |
| --- | --- |
| Picture | Rendered frame by frame from this template's own 3D scene, with made-up sample content. The assembly animation at the start was made for the film. All of it by the project's author; no footage from a stock library or anywhere else. |
| Music | Antonio Vivaldi, "Winter" from The Four Seasons (published 1725), first movement, played by the Air Force Strings of the United States Air Force Band, Jessica Dan, violin, recorded in 1999. Public domain: the composition by age, the recording as a work of the United States government. |

## Code from others

Installed by `npm install`, not copied into the repository: [three.js](https://threejs.org) (MIT) at run time; Vite, TypeScript, sharp, opentype.js and qrcode-generator (all MIT or Apache 2.0) for building and printing.

"QR Code" is a registered trademark of Denso Wave Incorporated.
