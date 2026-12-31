# Putting it online

`npm run build` writes the whole site to `dist/`: plain files, nothing to run on a server. Addresses inside the site are relative and its pages are `#/…` routes, so it works at the root of a domain, in a sub-folder, and without any rewrite rules.

Before you deploy, commit what `npm run cans` wrote (`content/labels/`, `content/cans/`, `public/models/machine.glb`). Hosts build from your repository, and the build stops if those files are behind `content/`.

## Vercel

1. Push the repository to GitHub.
2. In Vercel: **Add New → Project**, pick the repository.
3. It recognises Vite. Check the settings and deploy:
   - Build command: `npm run build`
   - Output directory: `dist`
   - Node.js version (Project Settings → General): 22 or newer (the build needs 22.12 at least)

## Netlify

1. **Add new site → Import an existing project**, pick the repository.
2. Build command `npm run build`, publish directory `dist`.
3. Set the Node version: add an environment variable `NODE_VERSION` = `22`.

Or keep the settings in the repository, as `netlify.toml`:

```toml
[build]
  command = "npm run build"
  publish = "dist"

[build.environment]
  NODE_VERSION = "22"
```

## GitHub Pages

1. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Add this file as `.github/workflows/pages.yml` and push to `main`:

```yaml
name: pages

on:
  push:
    branches: [main]
  workflow_dispatch:

# Nothing but reading the code, unless a job below asks for more.
permissions:
  contents: read

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
  deploy:
    needs: build
    runs-on: ubuntu-latest
    # Only this job, which runs none of the repository's code, may publish.
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

The site then lives at `https://<you>.github.io/<repository>/`. No base path needs setting.

## Any web server

You need Node.js 22.12 or newer.

```sh
npm ci
npm run build
```

Copy the contents of `dist/` to the server's web folder (`rsync -a dist/ you@host:/var/www/site/`, an FTP client, an S3 bucket: anything that serves files).

Two things make it faster, neither is required:

- Files under `assets/` have a fingerprint in their name and never change. They can be cached for a year: `Cache-Control: public, max-age=31536000, immutable`. Let `index.html` be fetched fresh.
- Turn on gzip or Brotli for `.js`, `.css`, `.html`, `.json` and `.glb`.

Serve it over HTTPS. Opening `dist/index.html` straight from the disk (`file://…`) does not work: browsers do not load modules that way. Use `npm run preview` to look at the build on your own machine.

## A custom domain

Follow your host's guide; nothing in the site needs to know its own address. If you want link previews to carry a picture, add your own `og:image` tag to `index.html`.
