import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/**
 * Writes dist/THIRD-PARTY-NOTICES.txt: the licence of everything in the build
 * that is someone else's. The MIT licence and the SIL Open Font License both
 * ask that their text travels with every copy, and a deployed site is a copy.
 *
 * Nothing is listed by hand. The code is found by where the bundled modules
 * come from (node_modules/<package>), the fonts by the .woff2 files the build
 * holds. One that has no licence text to go with it stops the build.
 *
 * The lettering on the cans and on the machine is not in this file: those
 * fonts are turned into outlines in pictures, and no font file of theirs ships.
 */

/** Code inside one package that is another's work: `package` is where its licence lies, beside the first. */
const INSIDE: { match: RegExp; name: string; package: string }[] = [
  { match: /[\\/]three[\\/]examples[\\/]jsm[\\/]libs[\\/]meshopt_decoder/, name: 'meshoptimizer (decoder, shipped with three.js)', package: 'meshoptimizer' },
];

const RULE = '-'.repeat(72);

export function noticesPlugin(): Plugin {
  let root = process.cwd();
  return {
    name: 'vending-notices',
    apply: 'build',
    configResolved(config) {
      root = config.root;
    },
    generateBundle(_options, bundle) {
      const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf8').replace(/\r\n?/g, '\n').trim();
      const sections = new Map<string, string>();

      // Code: every package a bundled module comes from, with the licence file that lies in it.
      const text = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n').trim();
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue;
        for (const id of Object.keys(file.modules)) {
          const m = /^(.*[\\/]node_modules[\\/])((?:@[^\\/]+[\\/])?[^\\/]+)[\\/](?!.*[\\/]node_modules[\\/])/.exec(id.split('?')[0].replace(/^\0/, ''));
          if (!m) continue;
          const inside = INSIDE.find((x) => x.match.test(id));
          const name = inside ? inside.name : m[2].replace(/\\/g, '/');
          if (sections.has(name)) continue;
          const dir = inside ? path.join(m[1], inside.package) : path.join(m[1], m[2]);
          const licence = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => /^licen[cs]e(\.(md|txt))?$/i.test(f)) : undefined;
          if (!licence) this.error(`"${name}" is in the build and has no licence file to ship with it (looked in ${dir}). Run npm install; if the package has none, do not bundle it.`);
          else sections.set(name, text(path.join(dir, licence)));
        }
      }

      // Fonts: every font file in the build, by the family its name starts with.
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !/\.(woff2?|ttf|otf)$/i.test(file.fileName)) continue;
        const family = path.basename(file.names?.[0] ?? file.fileName).split(/[-.]/)[0].toLowerCase();
        const licence = ['fonts', 'licenses', `${family}-OFL.txt`];
        if (!fs.existsSync(path.join(root, ...licence))) this.error(`The font ${file.fileName} is in the build and ${licence.join('/')} is missing. Every font that ships needs its licence text there (see fonts/README.md).`);
        sections.set(`${family} (font)`, read(...licence));
      }

      const names = [...sections.keys()].sort();
      const notices = [
        'THIRD-PARTY NOTICES',
        '',
        'This site includes the following work by others, each under its own licence.',
        ...names.map((name) => `  - ${name}`),
        '',
        ...names.flatMap((name) => [RULE, name, RULE, '', sections.get(name)!, '']),
      ].join('\n');
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source: notices });
    },
  };
}
