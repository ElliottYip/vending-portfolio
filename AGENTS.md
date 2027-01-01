# Notes for coding agents

This is a portfolio site template: a 3D vending machine whose cans are the owner's projects. Vite, TypeScript, three.js. No backend.

## Where things are

- `content/site.json`: the owner's name, the neon sign's two lines, about, contact, QR link, groups.
- `content/projects.json`: the projects, 1 to 16 (20 entries with drafts), in the order they are shown. Shelf codes (A1 …) follow from the order; they are not written anywhere. Each may have a `can` (layout, colours).
- `content/wraps/<slug>.svg` (optional): a can drawn by hand. It replaces the generated one.
- `content/labels/`, `content/cans/`, `public/models/machine.glb`: **generated** by `npm run cans`. Do not edit by hand; do commit them.
- `src/strings.json`: the interface's own words (buttons, headings). Not personal.
- `scripts/lib/content.mjs`: reads and validates `content/`. `scripts/lib/can-art.mjs`: draws cans. `scripts/lib/svg.mjs`: reads a hand-drawn can. `scripts/lib/printed.mjs`: tells whether the prints are current. `scripts/lib/machine-art.mjs`: draws the machine's sign, plate and key lettering.
- `src/three/`: the scene. `src/neon/`: the neon lettering. `config/`: the Vite plugins that feed `content/` to the site, and `config/notices-plugin.ts`, which writes the licences of bundled code and fonts to `dist/THIRD-PARTY-NOTICES.txt` (the text comes from `scripts/lib/notices.mjs`, which the check on `dist/` uses too).
- `docs/CONTENT.md` and `docs/CANS.md` describe every field.

## Rules

- To change what the site says, edit `content/`. Do not hard-code names, links or copy in `src/` or `index.html`.
- After any change in `content/`, run `npm run cans` and commit what it writes. The build stops when the cans are behind.
- Before finishing: `npm run check`, `npm test`, `npm run check:content` and `npm run build` must pass. CI runs the same four.
- A change to `scripts/lib/content.mjs`, `scripts/make-cans.mjs`, `scripts/lib/svg.mjs` or `config/content-plugin.ts` comes with a test in `test/` (Node's own test runner, no dependencies). Tests bring their own content and pictures (`test/helpers.mjs`); they must pass whatever is in `content/`.
- `"draft": true` keeps a project out of `dist/`, not out of the repository. Do not put anything private in `content/`.
- If you changed how the label peels or how a can's page opens and closes, also run `npm run build && npm run preview` and then `npm run check:select` and `npm run check:close` (they need a Chromium-based browser).
- If you changed how the page goes between Vending and Collection, or how the About panel opens and shuts, also run `npm run build && npm run preview` and then `npm run check:modes` (it needs a Chromium-based browser).
- If you changed how the label's back comes across after the label unrolls, or what happens on arrival at the machine on a narrow window, also run `npm run build && npm run preview` and then `npm run check:handoff` (same browser).
- The checks that need a browser start their own through `scripts/lib/cdp.mjs`, which takes whatever port is free and shuts only the browser it started. Do not give it a port number. If you change it, run `npm run check:driver`: it must leave another browser on the same machine alone.
- Fonts: only files whose licence allows redistribution, with the licence text in `fonts/licenses/` and a line in `fonts/README.md`. Never rely on a font installed on the machine: all lettering in pictures is turned into outlines from `fonts/`.
- Do not add secrets, personal data, analytics, or files you cannot redistribute.
- New can layouts go in `scripts/lib/can-art.mjs` (`LAYOUTS`); raise `ART_VERSION` when a drawing changes so every can is reprinted.
