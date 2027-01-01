# Changelog

## 1.0.1

- Fixed: going from Collection to Vending, the About and Contact panel showed over the machine for a third of a second and faded out.
- Smoother: the label's back starts across while the label is still coming to rest, and sets off at speed, so there is no stop between the two. It takes no longer than before.
- Smoother: on a narrow window, arriving at the machine, the list fades in and the line of words fades out over a fifth of a second. They used to change in one frame.
- The README shows a can being picked and peeled.
- Checks: `npm run check:modes` and `npm run check:handoff` watch for the three things above.
- Checks: the browser a check starts takes a free port, is the only one it talks to, and goes with its temporary directory when the check ends or is stopped (not when it is killed outright, with SIGKILL). Before, a check could drive and shut somebody else's browser. `npm run check:driver` shows it.

## 1.0.0

First public release.

- The vending machine scene: far view with a neon sign, the walk up, the machine, cans you take out and peel, project pages, and a Collection page that works without WebGL.
- All content in `content/site.json` and `content/projects.json`, checked with plain-language messages.
- `npm run cans`: eleven can layouts, eleven open fonts, your own SVG if you prefer, and a QR code from your link.
- Twelve sample projects.
- Guides for content, cans, deployment and asset sources.
- Tests (`npm test`) for the content checker, the can printer and the page template.
