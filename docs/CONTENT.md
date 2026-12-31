# Content

Everything the site says about you is in two files:

- `content/site.json`: you.
- `content/projects.json`: your projects.

Both are plain JSON. After you change one, the dev server (`npm run dev`) redraws what depends on it and reloads the page. Without the dev server, run `npm run cans`.

When something is wrong, `npm run cans`, `npm run dev` and `npm run build` all stop with a list: which file, which project, and what to write instead. Fix the list and run it again.

## `content/site.json`

```json
{
  "name": "Your Name",
  "tagline": "Small, useful software, kept cold.",
  "title": "Your Name — portfolio",
  "description": "Your Name makes small, useful software. {Count} projects, kept in a vending machine.",
  "about": ["First paragraph.", "Second paragraph."],
  "contact": [
    { "label": "Email", "value": "you@example.com", "href": "mailto:you@example.com" },
    { "label": "GitHub", "value": "github.com/your-name", "href": "https://github.com/your-name" }
  ],
  "qr": { "url": "https://example.com", "caption": "example.com" },
  "groups": {
    "apps": { "label": "Apps", "neon": "blue" },
    "tools": { "label": "Developer tools", "neon": "cyan" }
  }
}
```

| Field | Needed | What it is |
| --- | --- | --- |
| `name` | yes | Your name. Printed on the machine's sign, the neon sign and the plate, and used in the page title. If it is not in Latin letters, see `marquee.name`. |
| `neon` | no | The two lines of the neon sign along the path. Default: your name and `Portfolio`, so it follows `name`. Set it to say something else, for example `"neon": ["Open late", "Come in"]`; it is then yours to change when the name changes. The sign has room for about 18 letters on the first line and 20 on the second (wide letters such as M and W count for more, I and spaces for less); the check says when a line is too long. Capitals A–Z (most accents included), digits and `. , ' & ! ? - + / :`. It is shown in capitals whatever you type. |
| `tagline` | yes | The large line beside the machine. |
| `title` | no | The browser tab's title. Default: `<name> — portfolio`. If you set it, remember it when your name changes. |
| `description` | no | What search results and link previews show. Default: `<name>'s portfolio. {Count} projects, kept in a vending machine.` `{Count}` becomes the number of projects in words (`{count}` for lower case), and "One projects" is written "One project". |
| `about` | yes | A list of paragraphs for the About panel. |
| `contact` | yes | At least one way to reach you, each with a `label`, a `value` (what is shown) and an `href`: a full web address (`https://…`; `http://` is accepted too), `mailto:` and an address, or `tel:` and a number. |
| `qr.url` | yes | Where the QR code on the back of every can leads: a full web address. Up to 120 characters. Letters outside ASCII are stored the way browsers send them (`%E4%B8%AD`, `xn--…`), which takes more characters. |
| `qr.caption` | no | The small line under the QR code. Default: the address's host and path, `example.com/me`, without `https://`, any `?query` or `#part`. Latin letters only, like all the can's small print. |
| `qr.name` | no | What a screen reader says for the QR code. Default: `<name> at <caption>. Opens in a new tab.` |
| `groups` | no | The aisles of the Collection page. Each has a `label` and a `neon` colour: `cyan`, `blue`, `red` or `amber`. A project joins one with `"group": "apps"`. |
| `marquee.name` | no | A Latin spelling of your name for the machine: 22 characters at most. The sign uses it, and so do the neon sign and the plate unless you set those yourself. With `"name": "叶林"` and `"marquee": { "name": "Ye Lin" }` the page says 叶林 and the machine says Ye Lin. |
| `marquee.link` | no | The small words on the right of the sign. Default: `About me`. |
| `plate.title`, `plate.works`, `plate.spec` | no | The three lines of the small plate under the keys. `{COUNT}` in `works` becomes the number of projects. |
| `lang` | no | The language of the page's text, as a code such as `en`, `fr` or `zh-CN`. It is written into the page (`<html lang>`), which screen readers and translators go by. Default: `en`. |

## `content/projects.json`

A list. Its order is the order on the shelves. The projects are shared between the four shelves as evenly as they go, top shelf first, and a can's code is its shelf (A to D) and its place on it: two projects are A1 and B1; five are A1, A2, B1, C1, D1; twelve are A1–A3, B1–B3, C1–C3, D1–D3. You do not write the codes; they follow the list.

```json
[
  {
    "slug": "night-bus",
    "title": "Night Bus",
    "category": "Transit app",
    "group": "apps",
    "question": "When is the last bus home, really?",
    "problem": "Timetables stop being true after midnight. Night Bus watches the buses that are actually running.",
    "description": "A longer paragraph for the project's page.",
    "facts": {
      "goesIn": "Where you are, where home is",
      "comesOut": ["The last bus you can catch", "A leave-now alarm"],
      "madeWith": "Swift, GTFS feeds",
      "status": "In the App Store"
    },
    "site": "https://example.com/night-bus",
    "link": "https://github.com/your-name/night-bus",
    "can": { "layout": "motif", "motif": "bus", "colors": ["#0f1b3d", "#ffd23f", "#f4f1e8"] }
  }
]
```

| Field | Needed | What it is |
| --- | --- | --- |
| `slug` | yes | Lower-case letters, digits and hyphens, 48 characters at most. It is the project's address (`#/project/night-bus`) and the name of its files, so not a name Windows keeps for itself (`con`, `aux`, `nul`, `com1` …). |
| `title` | yes | The name on the can. Latin letters, unless the can is drawn by hand (see [CANS.md](CANS.md)). |
| `category` | yes | Two or three words under the name. |
| `question` | yes* | The line on the back of the can and at the top of its page. |
| `problem` | yes* | A sentence or two on the card that appears when the label is peeled. |
| `description` | yes* | The paragraph on the project's page. |
| `facts` | no | The "ingredients" on the back of the can and on the page: `goesIn`, `comesOut` (a list of up to four short lines), `madeWith`, `status`. The can's small print has Latin, Greek and Cyrillic letters. |
| `site` | no | The project's own website, a full address (`https://…`; `http://` is accepted). Shown as a link on its page. |
| `link` | no | Its source code, a full address. Shown as a second link. |
| `group` | no | One of the keys of `groups` in `site.json`. |
| `can` | no | How its can looks: `layout`, `colors`, `font` and the rest, all optional. See [CANS.md](CANS.md). Without it the can gets the `bigtype` layout in that layout's own colours. |
| `comingSoon` | no | `true` shows the can on the shelf, marked SOON on the screen, with no page behind it. The fields marked * are then not needed. |
| `draft` | no | `true` keeps the project out of the built site (`dist/`) altogether. It still shows in `npm run dev`, so you can work on it. It does **not** hide anything in your repository: the entry in this file and the can printed for it are committed like the rest, and in a public repository anyone can read them. Keep what must stay private out of the repository. |
| `showStatus` | no | `true` prints `facts.status` as a small tag on the Collection card. |

### How many

1 to 16 projects, drafts not counted, and 20 entries at most with the drafts. The machine has sixteen places, four on each of four shelves. Places without a project hold a plain aluminium can, so a machine with five projects still looks stocked.

### Taking a project out

Delete its entry and run `npm run cans`. Its printed files are removed for you.

## The interface's own words

Button labels, headings and screen-reader text are in `src/strings.json`. Change them there if you want the site in another language. Remember that the lettering on cans and on the machine is Latin only (see the README's limits).

## If something does not happen

- **I saved a file and the page did not change.** Some folders do not announce changes (network drives, some containers, WSL 1). Set the environment variable `WATCH_POLL` to `1` before starting the dev server (`WATCH_POLL=1 npm run dev` on macOS and Linux), or run `npm run cans` yourself and reload.
- **The build says the cans are out of date.** Run `npm run cans` and commit what it writes.
- **The Collection page shows flat labels, not cans.** The can pictures need a Chromium-based browser on the machine that runs `npm run cans`. Install Chrome, Edge, Chromium or Brave (or set `CHROME` to one) and run `npm run pictures`.
