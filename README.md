# vending-portfolio

A portfolio site in the shape of a vending machine standing in a desert at night. Every can is a project: walk up, pick one, take it out, peel its label.

The docs are being written. Until they land, the short version:

```sh
npm ci           # Node 22 or newer
npm run dev      # http://127.0.0.1:5173
```

Everything the site says is in two files, `content/site.json` (your name, the neon sign, About, Contact) and `content/projects.json` (one entry per can). After changing them run `npm run cans`, which prints the cans and the machine's sign again, then `npm run build`.

Code is MIT licensed. The fonts in `fonts/` and `src/fonts/` are under the SIL Open Font License; their licences are in `fonts/licenses/`.
