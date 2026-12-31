# Making cans

Each project gets a can. You describe it in `content/projects.json`; `npm run cans` prints it.

```json
"can": { "layout": "stripes", "colors": ["#f4ecd8", "#d5332a", "#1f3f8f"] }
```

```sh
npm run cans
```

For every project this writes:

| File | What it is |
| --- | --- |
| `content/labels/<slug>.png` | The whole print, all the way round the can: front, back panel, QR code. |
| `content/labels/<slug>.thumb.png` | The same, small, for the cans on the shelf. |
| `content/labels/<slug>.flat.webp` | The label that peels off, laid flat. |
| `content/cans/<slug>.webp`, `<slug>.turn.webp` | Two still pictures of the finished can, front and back, for the Collection page. |

It also redraws the sign and the plate inside `public/models/machine.glb`. Commit all of it: the site is built from these files, and the build refuses to run when they are behind `content/`.

Only cans that changed are printed again, so the second run is quick.

![The twelve sample cans](cans.jpg)

## Layouts

| `layout` | What it draws | Its usual font | Colours, in order |
| --- | --- | --- | --- |
| `bigtype` | The name as large as the can allows, one word to a line. | `poster` | ground, name, bands |
| `vertical` | The name running up the can, on bare metal unless you give a ground. | `tall` | ground, name, rule |
| `badge` | A round emblem with the name in it, bands round the top and bottom. | `script` | ground, emblem, lettering |
| `stripes` | Stripes all the way round and a plate on the front with the name. | `slab` | ground, first stripe, second stripe, plate |
| `shapes` | Squares, circles and quarter circles in a grid, the name set plainly on a block. | `sans` | ground, then one to three colours for the shapes |
| `scene` | A small landscape all the way round, under a sun or a moon. Choose it with `"scene"`: `dunes`, `waves`, `peaks`, `skyline`. | `serif` | sky, land, sun, lettering |
| `burst` | A sunburst in a ring, the name on a ribbon across it. | `script` | ground, rays, ribbon, lettering |
| `terminal` | A terminal window, monospaced, on a dark can. | `mono` | ground, type, highlights |
| `split` | Two colours meeting on a slant, the name's first letter very large. | `display` | first half, second half, lettering |
| `pattern` | A pattern all over and a round sticker with the name. Choose it with `"pattern"`: `dots`, `rain`, `checker`, `zigzag`, `confetti`, `grid`. Add a `"motif"` for a small picture on the sticker. | `round` | ground, pattern, accent, sticker |
| `motif` | One picture, large, with the name under it. Choose it with `"motif"`. | `round` | ground, picture, lettering |

Motifs: `moon`, `bus`, `pepper`, `lighthouse`, `radio`, `cup`, `umbrella`, `ghost`, `bolt`, `leaf`, `wave`.

## Colours

Two to four colours, the can's ground first.

- A colour is `"#rrggbb"`.
- `"metal"` as the ground prints nothing there: bare aluminium.
- `"silver"` anywhere is silver ink.

The first two are what every layout needs. Leave the third or fourth out and the printer picks something that reads well on what is under it. Leave `colors` out altogether and the layout uses its own.

## Fonts

Every layout has a usual font. To use another: `"can": { "layout": "bigtype", "font": "slab" }`.

| `font` | Typeface | Feels like |
| --- | --- | --- |
| `poster` | Anton | Tall, heavy capitals |
| `tall` | Bebas Neue | Narrow capitals |
| `sans` | Inter ExtraBold | Plain and modern |
| `wide` | Archivo Expanded Black Italic | Fast and wide |
| `serif` | Fraunces Black Italic | A soft, bookish italic |
| `display` | DM Serif Display | High-contrast serif |
| `script` | Pacifico | Brush script |
| `slab` | Alfa Slab One | Heavy slab |
| `round` | Fredoka Bold | Friendly and round |
| `hand` | Caveat Bold | Handwriting |
| `mono` | Space Mono Bold | Typewriter, terminal |

All are open fonts that ship in `fonts/`. Nothing depends on what is installed on your computer: the lettering is turned into outlines when the can is printed, so it looks the same on macOS, Linux and Windows.

If a name has a letter the chosen font lacks, the message tells you and suggests `"font": "sans"`, which covers the most.

## Drawing a can yourself

Put an SVG at `content/wraps/<slug>.svg` and it is used instead of the generated one.

The easiest start is to let the printer write its own drawing out and change that:

```sh
npm run cans -- --eject night-bus
```

This saves `content/wraps/night-bus.svg`. Open it in any vector editor. What to know:

- The artboard is 2262 × 1370 and wraps the can once. The front is centred on x = 565.5; the back panel on x = 1696.5. The left and right edges meet at the seam, so anything that crosses an edge must continue on the other side.
- The band from y = 130 to y = 1230 is the label that peels off. Above and below it is the can's shoulder and foot.
- Turn text into outlines before you save (in Inkscape: *Path → Object to Path*; in Figma: *Outline stroke / Flatten*; in Illustrator: *Create Outlines*). Text left as text is drawn with whatever font the machine that runs `npm run cans` happens to have.
- Keep the group with `id="ingredients"` if you want the back panel and its QR code; a `comingSoon` can has it removed.
- No embedded photos you do not have the right to publish.

Delete the file to go back to the generated can.

## The QR code

The back of every can carries a QR code made from `qr.url` in `content/site.json`. Change the address, run `npm run cans`, and every can is reprinted with the new code. Check it with your phone's camera on the Collection page.

## The pictures for the Collection page

The two still pictures per can are rendered from the real 3D can, by a Chromium-based browser run without a window (Chrome, Edge, Chromium or Brave, whichever is installed; or set the `CHROME` environment variable to one). No browser, no problem: everything else is printed, a note says the pictures were skipped, and the Collection shows the flat label in their place. Run `npm run pictures` later to draw them.

## Blender

`scripts/bake-cabinet-light.py` is not part of making cans. It is the Blender script that computed the light inside the cabinet (`src/three/light/`). You only need it if you change the machine's model; see [ASSETS.md](ASSETS.md).
