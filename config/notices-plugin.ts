import type { Plugin } from 'vite';
import { nameOfFont, nameOfModule, noticesText } from '../scripts/lib/notices.mjs';

/**
 * Writes dist/THIRD-PARTY-NOTICES.txt: the licence of everything in the build
 * that is someone else's. The MIT licence and the SIL Open Font License both
 * ask that their text travels with every copy, and a deployed site is a copy.
 *
 * Nothing is listed by hand. The code is found by where the bundled modules
 * come from (node_modules/<package>), the fonts by the font files the build
 * holds. One that has no licence text to go with it stops the build. The text
 * itself is written by scripts/lib/notices.mjs, which the check on the
 * finished build uses too.
 *
 * The lettering on the cans and on the machine is not in this file: those
 * fonts are turned into outlines in pictures, and no font file of theirs ships.
 */
export function noticesPlugin(): Plugin {
  let root = process.cwd();
  return {
    name: 'vending-notices',
    apply: 'build',
    configResolved(config) {
      root = config.root;
    },
    generateBundle(_options, bundle) {
      const names: string[] = [];
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk') for (const id of Object.keys(file.modules)) names.push(nameOfModule(id) ?? '');
        else names.push(nameOfFont(file.names?.[0] ?? file.fileName) ?? '');
      }
      let source = '';
      try {
        source = noticesText(root, names.filter(Boolean));
      } catch (error) {
        this.error((error as Error).message);
      }
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source });
    },
  };
}
