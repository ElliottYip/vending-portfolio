# Changelog

## Unreleased

- Fixed: going from Collection to Vending, the About and Contact panel showed over the machine for a third of a second and faded out. `npm run check:modes` watches for it.
- Smoother: the label's back starts across while the label is still coming to rest, and sets off at speed, so there is no stop between the two. It takes no longer than before.
- Smoother: on a narrow window, arriving at the machine, the list fades in and the line of words fades out over a fifth of a second. They used to change in one frame. `npm run check:handoff` watches both.
- Fixed in the checks: the browser they start no longer goes by a port number picked at random, which could be another browser's; that one was then driven and shut in its place. It takes a free port and is the only one they talk to and shut (`npm run check:driver`). However a check ends (finished, stopped with Ctrl-C or SIGTERM, or fallen over), its browser and the temporary directory made for it go with it. `check:handoff` no longer goes by the clock, so a slow machine gets the same answer.

## 1.0.0

First public release.

- The vending machine scene: far view with a neon sign, the walk up, the machine, cans you take out and peel, project pages, and a Collection page that works without WebGL.
- All content in `content/site.json` and `content/projects.json`, checked with plain-language messages.
- `npm run cans`: eleven can layouts, eleven open fonts, your own SVG if you prefer, and a QR code from your link.
- Twelve sample projects.
- Guides for content, cans, deployment and asset sources.
- Tests (`npm test`) for the content checker, the can printer and the page template.
