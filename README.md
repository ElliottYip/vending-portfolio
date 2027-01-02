# Vending Portfolio

A portfolio that is a vending machine. It stands in a desert at night; you walk up to it, pick a project off the shelf, take the can in your hand and peel its label to read what the project is.

![The machine at night, stocked with twelve sample cans](docs/cover.jpg)

Everything personal lives in two JSON files. Change the name and the sign on the machine, the neon sign along the path and the plate under the keys change with it. Describe a project and one command prints its can.

![A project is picked from the list on the machine's screen. Its can drops, comes to the hand, and the label is peeled off and turned over to show the question the project answers.](docs/peel.gif)

First used at [yilunye.com](https://yilunye.com).

**[简体中文](README.zh-CN.md)**

[![The last frame of the film: the machine lit up in the desert at night, and beside it a neon sign that reads OPEN SOURCE, MIT LICENSE, with this repository's address underneath.](docs/film.jpg)](https://github.com/ElliottYip/vending-portfolio/releases/download/v1.0.1/vending-portfolio-film-1080p.mp4)

A 29-second film of the template. Click the picture to download it (MP4, 1080p, about 39 MB); it does not play in the page. Music: Vivaldi, "Winter" (The Four Seasons), first movement, the Air Force Strings of the United States Air Force Band, Jessica Dan, violin, 1999, public domain.

## What you get

- A real-time 3D scene (three.js): the far view with a neon sign, the walk up, the machine with its dot-matrix screen, shelves and pickup bay.
- Cans you can take out, turn, and peel. Under the label: the problem the project solves, then its page.
- A Collection page that is plain HTML, so it works with no JavaScript and no WebGL, and search engines can read it.
- Keyboard all the way through, a reduced-motion mode, and a phone layout.
- A can printer: eleven layouts, eleven fonts, your colours. Or drop in your own SVG.
- No backend, no tracking, no web fonts fetched from anywhere. The build is a folder of static files.

## Run it in five minutes

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
git clone https://github.com/<you>/vending-portfolio.git
cd vending-portfolio
npm install
npm run dev
```

Open the address it prints (usually `http://127.0.0.1:5173`). You should see the machine with twelve sample cans.

## Make it yours

1. Open `content/site.json`. Change `name`, `tagline`, `about`, `contact` and `qr.url`. The sign on the machine, the neon sign, the plate, the browser tab's title and the line under the QR code all follow from those; set `neon`, `title`, `description` or `qr.caption` only if you want them to say something else.
2. Open `content/projects.json`. Replace the sample projects with yours: 1 to 16 of them. Shelf places without a project get a plain aluminium can.
3. Save. While `npm run dev` is running, the cans, the sign and the plate are redrawn on their own and the page reloads. Without the dev server, run `npm run cans`.
4. `npm run build` puts the finished site in `dist/`.

If you get something wrong (a missing comma, a colour that is not a colour, a seventeenth project) the message says which file, which project and what to write instead.

- [docs/CONTENT.md](docs/CONTENT.md): every field of the two files.
- [docs/CANS.md](docs/CANS.md): the layouts, fonts and colours of a can, and how to draw one yourself.
- [docs/DEPLOY.md](docs/DEPLOY.md): Vercel, Netlify, GitHub Pages, or any web server.
- [docs/ASSETS.md](docs/ASSETS.md): where each model, texture and font comes from.

## A can in thirty seconds

```json
{
  "slug": "night-bus",
  "title": "Night Bus",
  "category": "Transit app",
  "question": "When is the last bus home, really?",
  "problem": "Timetables stop being true after midnight. …",
  "description": "Night Bus is …",
  "link": "https://example.com/night-bus",
  "can": { "layout": "motif", "motif": "bus", "colors": ["#0f1b3d", "#ffd23f", "#f4f1e8"] }
}
```

```sh
npm run cans
```

That prints the full wrap (front, back panel with a QR code, small print), the small picture for the shelf, the flat label that peels off, and the two still pictures of the can for the Collection page.

![The twelve sample cans](docs/cans.jpg)

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | The site on your machine, redrawn as you edit `content/`. |
| `npm run cans` | Checks `content/` and prints every can that changed. |
| `npm run build` | Type-checks, builds to `dist/`, and checks the result. |
| `npm run preview` | Serves `dist/` the way a host would. |
| `npm run check` | Types only. |
| `npm test` | Tests of the content checker, the can printer and the page template. |
| `npm run check:content` | Fails if the printed cans are behind `content/`. |

## Browsers and limits

- Tested in Chrome only, at desktop and phone sizes. Safari and Firefox should work (nothing here is specific to Chrome) but have not been tested yet; if you find something, please open an issue. The 3D scene needs WebGL 2; without it visitors get the Collection page, which has everything.
- The lettering on cans and on the machine covers Latin, with accents; the small print also covers Greek and Cyrillic. The neon sign has capitals, digits and a little punctuation. Other scripts (Chinese, Japanese, Arabic …) work in all the page text. For your own name, add a Latin spelling once, `"marquee": { "name": "Ye Lin" }`, and the sign, the neon and the plate use it. For a project's name, draw that can yourself as an SVG ([docs/CANS.md](docs/CANS.md)): a hand-drawn can is not held to what the printer's fonts can spell.
- The machine holds 16 cans. That is the model, not a setting.
- The pictures of each can on the Collection page (a still, and a strip of the can turning) are rendered with a Chromium-based browser on your machine (Chrome, Edge, Chromium or Brave). Without one, `npm run cans` still prints everything else and says so; the Collection then shows the flat label. The dev server reprints cans as you edit but leaves these pictures to `npm run cans`.
- `"draft": true` keeps a project out of the built site, not out of your repository. If the repository is public, so are the draft's text and its can.
- The scene is about 1 MB of JavaScript (three.js) and 0.9 MB of models, loaded after the first paint.

## Licence

The code, the models and the textures are under the [MIT licence](LICENSE).

The fonts in `fonts/` and `src/fonts/` keep their own licence, the SIL Open Font License 1.1. Each one is listed in [fonts/README.md](fonts/README.md) with its licence text in `fonts/licenses/`.

A built site is a copy of other people's work too: three.js and the page's two fonts. `npm run build` writes their licences to `dist/THIRD-PARTY-NOTICES.txt`. Deploy that file with the rest of `dist/`; the build check fails without it.

The twelve sample projects are made up. Any likeness to a real product is an accident.
