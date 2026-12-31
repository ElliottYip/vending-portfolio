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
| `content/cans/<slug>.webp`, `<slug>.turn.webp` | For the Collection page: a still picture of the finished can, and a strip of 24 frames of it turning, shown when the card is pointed at. |

It also redraws the sign and the plate inside `public/models/machine.glb`, and keeps a record of what it printed in `content/labels/codes.json`. Commit all of it: the site is built from these files, and the build refuses to run when they are behind `content/`.

Only cans that changed are printed again, so the second run is quick. Nothing is written until every can has been drawn: if one of them has a mistake, the run stops with a message and all the files are as they were. The one exception is `--eject`, which saves `content/wraps/<slug>.svg` first; that file stays even if the run then stops.

The record also says which print each Collection picture was drawn from. When a can's print changes, its old pictures are deleted before the new print is written, and the build never shows a picture that was drawn from another print: until `npm run cans` has drawn it again (it needs a Chromium-based browser), the card shows the flat label. If a file is ever damaged or the record is lost, run `npm run cans` again and it is put right; `machine.glb` can also be taken back from git (`git checkout public/models/machine.glb`), since the sign and plate are simply drawn into it again.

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

Put an SVG at `content/wraps/<slug>.svg` and it is used instead of the generated one. The file name is the slug exactly, in lower case.

The easiest start is to let the printer write its own drawing out and change that:

```sh
npm run cans -- --eject night-bus
```

This saves `content/wraps/night-bus.svg`. From then on that file is the can. Its name, its colours and the text on its back are whatever is drawn in the file: changing them in `content/projects.json` changes the page, not the can. Delete the file to go back to the generated can.

Open it in any vector editor. What to know:

- The artboard is 2262 × 1370 (`viewBox="0 0 2262 1370"`) and wraps the can once. The front is centred on x = 565.5; the back panel on x = 1696.5. The left and right edges meet at the seam, so anything that crosses an edge must continue on the other side.
- The band from y = 130 to y = 1230 is the label that peels off. Above and below it is the can's shoulder and foot.
- Turn text into outlines before you save (in Inkscape: *Path → Object to Path*; in Figma: *Outline stroke / Flatten*; in Illustrator: *Create Outlines*). A file with `<text>` in it is refused: text is drawn with whatever font the computer has, and would come out differently elsewhere.
- Everything must be in the file. `<image>`, links to other files and fonts or styles fetched from elsewhere are refused. Gradients, clips and masks defined in the same file (`fill="url(#name)"`) are fine.
- A hand-drawn can is not checked against the printer's fonts, so its project may have a name in any script. Draw the name yourself.

### The back panel and the QR code

The back panel is the group with `id="ingredients"`. The printer needs to find it for two reasons: to know where the QR code is (the page puts a link over it), and to leave the whole panel out for a project that is only announced. So:

- Keep it one group, `<g id="ingredients" …>`, directly under `<svg>` (not inside another group), with at most a `transform="translate(x y)"` on it. How your editor writes the tag (the order of attributes, the quotes, the spacing) does not matter.
- Keep the QR code's tile in it: `<rect id="qr-tile" … fill="#fff"/>`, a plain rectangle without a transform, inside the peel-off band. The printer finds it by that id. In a file without the id it accepts the panel's one white square; if the panel has several white squares (or none), it stops and asks you to put `id="qr-tile"` on the right one.
- If you do not want a back panel, delete the group. The page then has no QR link.
- Anything the printer cannot make sense of (two things with that id, the panel rotated, the tile missing) stops the run with a message that says what to change. It never guesses.

The QR code in a saved file was made for the address `content/site.json` had at the time; the group remembers it in `data-qr`. If you change `qr.url` later, the printer stops and tells you, so that a can is never printed with a code that leads somewhere other than the page's link. Then either delete the file and `--eject` again, or put a new code in yourself and update `data-qr`. Remove `data-qr` altogether and the code is yours to look after.

### A hand-drawn can that is only announced

For a project with `"comingSoon": true` the printer removes the `ingredients` group, so nothing that is read off the back is printed. In a hand-drawn file without that group it cannot know whether the artwork shows something that is not public yet, and it stops. If everything drawn in the file may be shown now, say so:

```json
"can": { "frontOnly": true }
```

## The QR code

The back of every generated can carries a QR code made from `qr.url` in `content/site.json`. Change the address, run `npm run cans`, and every can is reprinted with the new code. Check it with your phone's camera on the Collection page. (Hand-drawn cans: see above.)

## The pictures for the Collection page

Each can's still picture and its strip of 24 turning frames are rendered from the real 3D can, by a Chromium-based browser run without a window (Chrome, Edge, Chromium or Brave, whichever is installed; or set the `CHROME` environment variable to one). `npm run cans` does this as its last step, for the cans that changed.

No browser, no problem: everything else is printed, a note says the pictures were skipped, and the Collection shows the flat label in their place (for a can that is only announced, a small copy of its print). Run `npm run pictures` later to draw them, or `npm run pictures -- night-bus` for one can.

The dev server reprints cans as you edit, but does not draw these pictures: until the next `npm run cans`, an edited can is shown flat on the Collection page.

## Blender

`scripts/bake-cabinet-light.py` is not part of making cans. It is the Blender script that computed the light inside the cabinet (`src/three/light/`). You only need it if you change the machine's model; see [ASSETS.md](ASSETS.md).
