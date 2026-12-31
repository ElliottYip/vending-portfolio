import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { assignCodes, countWord, machineMark, printed } from '../scripts/lib/codes.mjs';
import { designOf, loadContent } from '../scripts/lib/content.mjs';

/**
 * Single gate for what reaches the browser.
 *
 * Everything a site says is in `content/site.json` and `content/projects.json`
 * (read and checked by scripts/lib/content.mjs). The cans' prints and pictures
 * live in `content/` too, outside `src/` and `public/`, so nothing is bundled
 * unless this plugin hands it over. It numbers the cans (scripts/lib/codes.mjs),
 * leaves drafts out of a production build and
 * then provides three things from the same list:
 * the `virtual:content` module, the static HTML for the collection, and the
 * per-project image files.
 *
 * The collection HTML is complete on its own: with JavaScript off, or without
 * WebGL, every project can still be read from it.
 *
 * Every picture's address ends in `?v=` and a few characters taken from the
 * file's contents, like the models' (config/boot-plugin.ts). The file keeps
 * its name; the address changes when the picture does, so a host may cache
 * pictures for as long as it likes and a redrawn label is still fetched.
 */

interface GroupCopy {
  label: string;
  /** One of the neon colours in src/styles/collection.css. */
  neon: string;
}

interface ProjectCopy {
  title: string;
  category: string;
  question: string;
  description: string;
  /** What the project solves, in a sentence or two. Shown on the unrolled label. */
  problem: string;
  /** The label's "ingredients". Only published projects have them. */
  facts?: { goesIn?: string; comesOut?: string[]; madeWith?: string; status?: string };
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const MIME: Record<string, string> = { '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };

export function contentPlugin(options: { includeUnpublished: boolean }): Plugin & { api: { thumbs(): string[]; slugs(): string[] } } {
  const VIRTUAL = 'virtual:content';
  const RESOLVED = '\0' + VIRTUAL;
  let root = process.cwd();
  /** In a development preview: the printing that is under way, if any. Pages wait for it. */
  let printing: Promise<void> = Promise.resolve();

  const dir = (...p: string[]) => path.join(root, 'content', ...p);

  const versions = new Map<string, { stamp: string; version: string }>();
  /** A picture's address: its path under content/, and a version from its contents. */
  function versioned(rel: string) {
    const file = dir(rel);
    const stat = fs.statSync(file);
    const stamp = `${stat.size}:${stat.mtimeMs}`;
    let known = versions.get(file);
    if (known?.stamp !== stamp) {
      known = { stamp, version: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10) };
      versions.set(file, known);
    }
    return `${rel}?v=${known.version}`;
  }
  /** The path of the file an address stands for. */
  const bare = (url: string) => url.split('?')[0];
  const readJson = (file: string) => JSON.parse(fs.readFileSync(dir(file), 'utf8'));

  function load() {
    const { site, registry, copy } = loadContent(root);
    const all: Record<string, ProjectCopy> = copy.projects;
    // Projects that are shown first, in the order of the file, then the drafts: the
    // same codes in a development preview and in a production build.
    const coded = assignCodes(registry);
    // The cans are printed by `npm run cans`, which records what it printed
    // them from; content that has moved on since must not be built.
    type Drawn = { code: string; printed: string; qr: { x: number; y: number; width: number; height: number } | null; paper: [number, number, number]; ground?: [number, number, number] | null };
    const drawn: { machine?: string; plate?: { count: number }; labels?: Record<string, Drawn> } = fs.existsSync(dir('labels', 'codes.json')) ? readJson('labels/codes.json') : {};
    const stale: string[] = [];
    for (const p of coded) {
      const d = drawn.labels?.[p.slug];
      if (!d || d.code !== p.code || d.printed !== printed(p.code, all[p.slug], copy.label, !!p.comingSoon, designOf(root, p))) stale.push(`the can of "${p.slug}"`);
    }
    const publishedCount = coded.filter((p) => p.visibility === 'public').length;
    if (drawn.machine !== machineMark(site, publishedCount)) stale.push("the machine's sign and plate");
    if (stale.length) {
      const error = new Error(`content/ has changed since the cans were last printed (${stale.length > 3 ? `${stale.slice(0, 3).join(', ')} and ${stale.length - 3} more` : stale.join(', ')}).\n\n  Run: npm run cans\n`);
      (error as Error & { stale?: boolean }).stale = true;
      throw error;
    }
    const drawnFor = (slug: string) => drawn.labels![slug];
    const projects = coded
      .filter((p) => options.includeUnpublished || p.visibility === 'public')
      .map((p) => {
        const text = all[p.slug];
        const soon = !!p.comingSoon;
        const hasRender = fs.existsSync(dir('cans', `${p.slug}.webp`));
        const hasTurn = hasRender && fs.existsSync(dir('cans', `${p.slug}.turn.webp`));
        return {
          /** Shelf code, as printed on the label: A1. Follows the published list. */
          code: p.code,
          slug: p.slug,
          title: text.title,
          category: text.category,
          // An announced project says its name and its kind, and nothing else yet.
          question: soon ? '' : text.question,
          description: soon ? '' : text.description,
          problem: soon ? '' : text.problem,
          facts: soon ? null : (text.facts ?? null),
          link: soon ? null : (p.link ?? null),
          site: soon ? null : (p.site ?? null),
          /** Announced, not open: on the shelf, and not to be taken. */
          soon,
          /** The status line, where the card and the sheet show it as well. */
          stage: soon ? String(copy.collection.soon) : p.showStatus ? (text.facts?.status ?? null) : null,
          /** Where the QR code is on the flat picture of the print, as shares of its width and height. */
          qr: soon ? null : drawnFor(p.slug).qr,
          group: p.group ?? null,
          /** The print's main colour, linear RGB: what the can shows until its artwork has loaded. */
          paper: drawnFor(p.slug).paper,
          /** The colour of the can under the part of the print that comes off, linear RGB. None: bare metal. */
          ground: drawnFor(p.slug).ground ?? null,
          /** The print all the way round, and a small copy of it for the shelf. */
          label: versioned(`labels/${p.slug}.png`),
          thumb: versioned(`labels/${p.slug}.thumb.png`),
          /** The middle of the print laid flat: the picture at the top of the project's page. */
          flat: soon ? null : versioned(`labels/${p.slug}.flat.webp`),
          // Pre-rendered can picture for the collection. Falls back to the flat
          // print until `npm run pictures` has produced one.
          image: versioned(hasRender ? `cans/${p.slug}.webp` : soon ? `labels/${p.slug}.thumb.png` : `labels/${p.slug}.flat.webp`),
          imageIsRender: hasRender,
          /** Strip of frames of the can turning, shown on hover and focus. */
          turn: hasTurn ? versioned(`cans/${p.slug}.turn.webp`) : null,
          pending: p.visibility !== 'public',
        };
      });
    const { projects: _drop, ...strings } = copy;
    // The count in the site's description follows the published list.
    const word = countWord(publishedCount);
    strings.site = {
      ...strings.site,
      description: String(strings.site.description)
        .replace('{Count}', word[0].toUpperCase() + word.slice(1))
        .replace('{count}', word),
    };
    // Only the groups this build shows. A group whose projects are all
    // unpublished leaves no trace, like the projects themselves.
    const known: Record<string, GroupCopy> = copy.collection.groups ?? {};
    for (const p of projects) {
      if (p.group && !known[p.group]) throw new Error(`content/site.json has no group "${p.group}" (${p.slug})`);
    }
    const groups = Object.fromEntries(Object.entries(known).filter(([key]) => projects.some((p) => p.group === key)));
    return { strings: { ...strings, collection: { ...strings.collection, groups } }, projects };
  }

  /** Files this build may serve, keyed by URL path relative to the base. */
  function files() {
    const map = new Map<string, string>();
    for (const p of load().projects) {
      for (const url of [p.label, p.thumb, p.flat, p.imageIsRender ? p.image : null, p.turn]) {
        if (url) map.set(bare(url), dir(bare(url)));
      }
    }
    return map;
  }

  /**
   * The collection as a shop: one aisle per group, each a sign and a shelf of
   * cans. `src/collection.ts` and the can animation in `src/main.ts` rely on
   * `li.card#can-<slug>`, `.card-figure img` and `.card-title a`.
   */
  function collectionHtml() {
    const { strings: t, projects } = load();
    type Item = (typeof projects)[number];
    const fill = (text: string, values: Record<string, string | number>) =>
      text.replace(/\{(\w+)\}/g, (_m: string, k: string) => String(values[k] ?? ''));

    /** The label's ingredients as text, for a reader without the picture or without script. */
    const factsHtml = (p: Item) => {
      const f = p.facts ?? {};
      const rows: [string, string[]][] = [
        [t.label.goesIn, f.goesIn ? [f.goesIn] : []],
        [t.label.comesOut, f.comesOut ?? []],
        [t.label.madeWith, f.madeWith ? [f.madeWith] : []],
        [t.label.status, f.status ? [f.status] : []],
      ];
      const body = rows.filter(([, values]) => values.length).map(([name, values]) => `<div><dt>${esc(name)}</dt>${values.map((v) => `<dd>${esc(v)}</dd>`).join('')}</div>`).join('');
      return body ? `\n                  <dl class="card-facts">${body}</dl>` : '';
    };

    const card = (p: Item, lead: boolean, last: boolean) => {
      const size = p.imageIsRender ? 'width="480" height="720"' : 'width="1440" height="700"';
      const classes = ['card', p.imageIsRender ? '' : 'card--flat', lead ? 'card--lead' : '', last ? 'card--last' : '', p.soon ? 'card--soon' : ''].filter(Boolean).join(' ');
      // Announced only: the can, its code, its name and the word that it is coming.
      // Nothing to open, so no link, no question and no call to peel the label.
      if (p.soon)
        return `
            <li class="${classes}" id="can-${esc(p.slug)}" data-code="${p.code}" data-row="${p.code[0]}" data-group="${esc(p.group ?? '')}">
              <div class="card-figure">
                <img src="${p.image}" alt="" loading="lazy" decoding="async" ${size}>${
                  p.turn ? `<span class="card-turn" data-turn="${p.turn}" aria-hidden="true"></span>` : ''
                }<span class="card-glow" aria-hidden="true"></span>
              </div>
              <div class="card-tag">
                <p class="card-code"><span>${p.code}</span> ${esc(p.category)}<i class="card-stage">${esc(p.stage ?? '')}</i></p>
                <h4 class="card-title">${esc(p.title)}</h4>
              </div>
            </li>`;
      return `
            <li class="${classes}" id="can-${esc(p.slug)}" data-code="${p.code}" data-row="${p.code[0]}" data-group="${esc(p.group ?? '')}"${p.link ? ' data-open' : ''}>
              <div class="card-figure">
                <img src="${p.image}" alt="" loading="lazy" decoding="async" ${size}>${
                  p.turn ? `<span class="card-turn" data-turn="${p.turn}" aria-hidden="true"></span>` : ''
                }<span class="card-glow" aria-hidden="true"></span>
              </div>
              <div class="card-tag">
                <p class="card-code"><span>${p.code}</span> ${esc(p.category)}${p.stage ? `<i class="card-stage">${esc(p.stage)}</i>` : ''}</p>
                <h4 class="card-title"><a href="#/project/${esc(p.slug)}">${esc(p.title)}</a></h4>
                <p class="card-question">${esc(p.question)}</p>
                <p class="card-cta" aria-hidden="true"><span>${esc(t.collection.cta)}</span><span class="card-cta-arrow">→</span></p>
                <div class="card-more" id="/project/${esc(p.slug)}">
                  <p>${esc(p.description)}</p>${factsHtml(p)}
                  ${p.site ? `<p><a href="${esc(p.site)}" target="_blank" rel="noopener" aria-label="${esc(fill(t.detail.siteName, { title: p.title, host: new URL(p.site).host }))}">${esc(fill(t.detail.site, { host: new URL(p.site).host }))}</a></p>` : ''}
                  ${p.link ? `<p><a href="${esc(p.link)}" target="_blank" rel="noopener">${esc(t.collection.sourceLink)}</a></p>` : ''}
                </div>
                ${p.pending ? `<p class="card-pending">${esc(t.dev.pending)}</p>` : ''}
              </div>
            </li>`;
    };

    const groups: Record<string, GroupCopy> = t.collection.groups;
    const aisles = Object.entries(groups).map(([key, copy]) => ({ key, copy, items: projects.filter((p) => p.group === key) }));
    const loose = projects.filter((p) => !p.group);
    if (loose.length) aisles.push({ key: '', copy: { label: '', neon: 'cyan' }, items: loose });

    return aisles
      .map(({ key, copy, items }, i) => {
        const count = items.length === 1 ? t.collection.canOne : fill(t.collection.canMany, { n: items.length });
        const sign = copy.label
          ? `
          <div class="aisle-sign">
            <p class="aisle-no">${esc(fill(t.collection.aisle, { n: String(i + 1).padStart(2, '0') }))}</p>
            <h3 class="aisle-name" id="aisle-${esc(key)}">${esc(copy.label)}</h3>
            <p class="aisle-count">${esc(count)}</p>
          </div>`
          : '';
        return `
        <li class="aisle" data-aisle="${esc(key)}" data-neon="${esc(copy.neon)}" data-count="${items.length}">${sign}
          <ul class="shelf"${copy.label ? ` aria-labelledby="aisle-${esc(key)}"` : ''}>${items.map((p, n) => card(p, n === items.findIndex((q) => !q.soon), n === items.length - 1)).join('')}
          </ul>
        </li>`;
      })
      .join('');
  }

  function aboutHtml() {
    const { strings: t } = load();
    return t.about.body.map((b: string) => `<p>${esc(b)}</p>`).join('');
  }

  function contactHtml() {
    const { strings: t } = load();
    return t.contact.items
      .map((c: { label: string; value: string; href: string }) => {
        if (!c.href) throw new Error(`content/site.json: contact "${c.label}" has no href`);
        // Only a web address is a profile and opens another site; mail and phone links are neither.
        const rel = /^https?:/.test(c.href) ? ' rel="me noopener"' : '';
        return `<li><span>${esc(c.label)}</span><a href="${esc(c.href)}"${rel}>${esc(c.value)}</a></li>`;
      })
      .join('');
  }

  return {
    name: 'vending-content',
    api: {
      /** The shelf thumbnails this build shows, as addresses relative to the base. */
      thumbs: () => load().projects.map((p) => p.thumb),
      /** The addresses of the projects this build shows. */
      slugs: () => load().projects.map((p) => p.slug),
    },
    configResolved(config) {
      root = config.root;
    },
    resolveId(id) {
      return id === VIRTUAL ? RESOLVED : null;
    },
    async load(id) {
      if (id !== RESOLVED) return null;
      await printing;
      for (const f of ['projects.json', 'site.json']) this.addWatchFile(dir(f));
      return `export default ${JSON.stringify(load())};`;
    },
    async transformIndexHtml(html) {
      await printing;
      const { strings: t } = load();
      return html
        .replace('<!--@collection-->', collectionHtml())
        .replace('<!--@about-->', aboutHtml())
        .replace('<!--@contact-->', contactHtml())
        .replace(/%(\w+(?:\.\w+)+)%/g, (_m, key: string) => {
          const value = key.split('.').reduce((o: any, k) => o?.[k], t);
          if (typeof value !== 'string') throw new Error(`index.html: unknown string %${key}%`);
          return esc(value);
        });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url || '').split('?')[0]).replace(/^\//, '');
        let file: string | undefined;
        try {
          file = files().get(url);
        } catch {
          // The content is being printed again, or needs fixing; the page itself says which.
        }
        if (!file) return next();
        res.setHeader('Content-Type', MIME[path.extname(file)] ?? 'application/octet-stream');
        fs.createReadStream(file).pipe(res);
      });

      // While `npm run dev` is on, the cans and the machine's sign are printed
      // again whenever content/ changes, so an edit shows up without another
      // command. Only the collection's can pictures wait for `npm run cans`.
      const isInput = (f: string) => /[\\/]content[\\/](site\.json|projects\.json|wraps[\\/][^\\/]+\.svg)$/.test(f);
      const print = async () => {
        try {
          load();
          return;
        } catch (error) {
          if (!(error as { stale?: boolean }).stale) {
            server.config.logger.error(`\n${(error as Error).message}\n`);
            return;
          }
        }
        server.config.logger.info('content/ changed: printing the cans again...', { timestamp: true });
        try {
          const { drawAll } = await import('../scripts/make-cans.mjs');
          const { unpictured } = await drawAll({ log: () => {} });
          server.config.logger.info(`printed.${unpictured.length ? ` The collection shows ${unpictured.length === 1 ? 'one can' : `${unpictured.length} cans`} flat until you run: npm run cans` : ''}`, { timestamp: true });
        } catch (error) {
          server.config.logger.error(`\n${(error as Error).message}\n`);
        }
      };
      printing = print();
      server.watcher.add(dir());
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onChange = (f: string) => {
        if (!f.startsWith(dir()) || !isInput(f)) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          printing = printing.then(print).then(() => {
            const module = server.moduleGraph.getModuleById(RESOLVED);
            if (module) server.moduleGraph.invalidateModule(module);
            server.ws.send({ type: 'full-reload' });
          });
        }, 120);
      };
      for (const event of ['change', 'add', 'unlink'] as const) server.watcher.on(event, onChange);
    },
    generateBundle() {
      for (const [fileName, file] of files()) {
        this.emitFile({ type: 'asset', fileName, source: fs.readFileSync(file) });
      }
    },
  };
}
