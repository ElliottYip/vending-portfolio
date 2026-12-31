# Notes for coding agents

This is a portfolio site template: a 3D vending machine whose cans are the owner's projects. Vite, TypeScript, three.js. No backend.

## Where things are

- `content/site.json`: the owner's name, the neon sign's two lines, about, contact, QR link, groups.
- `content/projects.json`: the projects, 1 to 16, in shelf order. Each has a `can` (layout, colours).
- `content/wraps/<slug>.svg` (optional): a can drawn by hand. It replaces the generated one.
- `content/labels/`, `content/cans/`, `public/models/machine.glb`: **generated** by `npm run cans`. Do not edit by hand; do commit them.
- `src/strings.json`: the interface's own words (buttons, headings). Not personal.
- `scripts/lib/content.mjs`: reads and validates `content/`. `scripts/lib/can-art.mjs`: draws cans. `scripts/lib/machine-art.mjs`: draws the machine's sign, plate and key lettering.
- `src/three/`: the scene. `src/neon/`: the neon lettering. `config/`: the Vite plugins that feed `content/` to the site.
- `docs/CONTENT.md` and `docs/CANS.md` describe every field.

## Rules

- To change what the site says, edit `content/`. Do not hard-code names, links or copy in `src/` or `index.html`.
- After any change in `content/`, run `npm run cans` and commit what it writes. The build stops when the cans are behind.
- Before finishing: `npm run check`, `npm run check:content` and `npm run build` must pass. CI runs the same three.
- If you changed how the label peels or how a can's page opens and closes, also run `npm run build && npm run preview` and then `npm run check:select` and `npm run check:close` (they need a Chromium-based browser).
- Fonts: only files whose licence allows redistribution, with the licence text in `fonts/licenses/` and a line in `fonts/README.md`. Never rely on a font installed on the machine: all lettering in pictures is turned into outlines from `fonts/`.
- Do not add secrets, personal data, analytics, or files you cannot redistribute.
- New can layouts go in `scripts/lib/can-art.mjs` (`LAYOUTS`); raise `ART_VERSION` when a drawing changes so every can is reprinted.
