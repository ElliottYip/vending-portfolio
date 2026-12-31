# Fonts

Every piece of lettering in a picture (on cans, on the machine's sign and plate, on its keys) is drawn from the files in this folder and turned into outlines, so nothing depends on fonts installed on the computer that runs `npm run cans`. The page itself uses the two `.woff2` families in `src/fonts/`.

All of them are under the SIL Open Font License 1.1, which allows use, bundling and redistribution, also commercially, as long as the licence travels with the files. The files are as [Google Fonts](https://fonts.google.com) serves them and have not been edited here: for a variable family, the static file at one weight and width; for the page, its Latin and Latin Extended `.woff2` subsets.

| File | Typeface | Used for | Licence text |
| --- | --- | --- | --- |
| `Anton.ttf` | Anton | can font `poster` | `licenses/anton-OFL.txt` |
| `BebasNeue.ttf` | Bebas Neue | can font `tall` | `licenses/bebasneue-OFL.txt` |
| `Inter-400.ttf`, `-500`, `-700`, `-800` | Inter | can font `sans`, the back panel of every can, the machine's plate and keys | `licenses/inter-OFL.txt` |
| `Archivo-ExpandedBlackItalic.ttf` | Archivo (width 125, weight 900, italic) | can font `wide`, the neon lettering | `licenses/archivo-OFL.txt` |
| `Archivo-CondensedBlackItalic.ttf` | Archivo (width 75, weight 900, italic) | the name on the machine's sign | `licenses/archivo-OFL.txt` |
| `Fraunces-BlackItalic.ttf` | Fraunces | can font `serif` | `licenses/fraunces-OFL.txt` |
| `DMSerifDisplay.ttf` | DM Serif Display | can font `display` | `licenses/dmserifdisplay-OFL.txt` |
| `Pacifico.ttf` | Pacifico | can font `script` | `licenses/pacifico-OFL.txt` |
| `AlfaSlabOne.ttf` | Alfa Slab One | can font `slab` | `licenses/alfaslabone-OFL.txt` |
| `Fredoka-Bold.ttf` | Fredoka | can font `round` | `licenses/fredoka-OFL.txt` |
| `Caveat-Bold.ttf` | Caveat | can font `hand` | `licenses/caveat-OFL.txt` |
| `SpaceMono-Bold.ttf` | Space Mono | can font `mono` | `licenses/spacemono-OFL.txt` |

In `src/fonts/`:

| File | Typeface | Used for |
| --- | --- | --- |
| `inter-latin.woff2`, `inter-latin-ext.woff2` | Inter (variable weight) | all text on the page |
| `archivo-expanded-black-italic-latin.woff2` | Archivo | the neon heading of the Collection page |

Two of the licences name a Reserved Font Name ("Alfa Slab" and "Source", the latter for DM Serif Display). That restricts what a *modified* font may be called. These files are not modified.

`src/neon/assets/outlines.json` holds the neon sign's letter shapes. It is made from `Archivo-ExpandedBlackItalic.ttf` by `npm run outlines`.

## Adding one

For a font the page itself loads (a `.woff2` in `src/fonts/`): name its licence `licenses/<family>-OFL.txt`, where `<family>` is the file name up to the first hyphen (`inter-latin.woff2` → `inter-OFL.txt`). The build copies that text into `dist/THIRD-PARTY-NOTICES.txt` and stops if it is missing.

For a font used on cans:

1. Check its licence allows redistribution (OFL, Apache 2.0 and similar do). Put the licence text in `licenses/`.
2. Put the `.ttf` here (a static file, not a variable one).
3. Add a line to `FONTS` in `scripts/lib/can-art.mjs`, and a row to the table above.
