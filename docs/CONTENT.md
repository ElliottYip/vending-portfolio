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
  "neon": ["Your Name", "Portfolio"],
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
| `name` | yes | Your name. Printed on the machine's sign and its plate, and used in the page title. |
| `neon` | no | The two lines of the neon sign beside the walk. Default: your name and `Portfolio`. Capitals A–Z (accents included), digits and `. , ' & ! ? - + / :`. It is shown in capitals whatever you type. |
| `tagline` | yes | The large line beside the machine. |
| `title` | no | The browser tab's title. Default: `<name> — portfolio`. |
| `description` | no | What search results and link previews show. `{Count}` becomes the number of projects, in words. |
| `about` | yes | A list of paragraphs for the About panel. |
| `contact` | yes | At least one way to reach you. `href` must start with `https://`, `mailto:` or `tel:`. |
| `qr.url` | yes | Where the QR code on the back of every can leads. Up to 120 characters. |
| `qr.caption` | no | The small text under the QR code. Default: the address without `https://`. |
| `groups` | no | The aisles of the Collection page. Each has a `label` and a `neon` colour: `cyan`, `blue`, `red` or `amber`. A project joins one with `"group": "apps"`. |
| `marquee.name` | no | The name on the machine's sign, if it should differ from `name` (22 characters at most, Latin letters). |
| `marquee.link` | no | The small words on the right of the sign. Default: `About me`. |
| `plate.title`, `plate.works`, `plate.spec` | no | The three lines of the small plate under the keys. `{COUNT}` in `works` becomes the number of projects. |
| `lang` | no | The page's language code. Default: `en`. |

## `content/projects.json`

A list. The order is the order on the shelves: the first project is A1, the next A2, and so on along each shelf.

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
| `slug` | yes | Lower-case letters, digits and hyphens. It is the project's address (`#/project/night-bus`) and the name of its files. |
| `title` | yes | The name on the can. |
| `category` | yes | Two or three words under the name. |
| `question` | yes* | The line on the back of the can and at the top of its page. |
| `problem` | yes* | A sentence or two on the card that appears when the label is peeled. |
| `description` | yes* | The paragraph on the project's page. |
| `facts` | no | The "ingredients" on the back of the can and on the page: `goesIn`, `comesOut` (up to four short lines), `madeWith`, `status`. |
| `site` | no | The project's own website. Shown as a button on its page. |
| `link` | no | Its source code. Shown as a second button. |
| `group` | no | One of the keys of `groups` in `site.json`. |
| `can` | no | How its can looks. See [CANS.md](CANS.md). Without it the can gets the `bigtype` layout in its own colours. |
| `comingSoon` | no | `true` shows the can on the shelf, marked SOON on the screen, with no page behind it. The fields marked * are then not needed. |
| `draft` | no | `true` keeps the project out of the built site altogether. It still shows in `npm run dev`, so you can work on it. |
| `showStatus` | no | `true` prints `facts.status` as a small tag on the Collection card. |

### How many

1 to 16 projects, drafts not counted. The machine has sixteen places, four on each of four shelves. Places without a project hold a plain aluminium can, so a machine with five projects still looks stocked.

### Taking a project out

Delete its entry and run `npm run cans`. Its printed files are removed for you.

## The interface's own words

Button labels, headings and screen-reader text are in `src/strings.json`. Change them there if you want the site in another language. Remember that the lettering on cans and on the machine is Latin only (see the README's limits).

## If something does not happen

- **I saved a file and the page did not change.** Some folders do not announce changes (network drives, some containers, WSL 1). Start the dev server with `WATCH_POLL=1 npm run dev`, or run `npm run cans` yourself and reload.
- **The build says the cans are out of date.** Run `npm run cans` and commit what it writes.
- **The Collection page shows flat labels, not cans.** The can pictures need a Chromium-based browser on the machine that runs `npm run cans`. Install Chrome, Edge, Chromium or Brave (or set `CHROME` to one) and run `npm run pictures`.
