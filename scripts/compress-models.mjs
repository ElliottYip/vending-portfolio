#!/usr/bin/env node
// Packs the two models in public/models in place: merges the machine's fixed
// parts and compresses the geometry (see scripts/lib/pack-glb.mjs).
//
//   node scripts/compress-models.mjs            pack both models
//   node scripts/compress-models.mjs --check    only report what is there
//
// The two models in the repository are already packed. This is for a model you
// exported again yourself (see docs/ASSETS.md). A file that is already packed is left alone.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compress, MACHINE_KEEP, mergeStatic, readGlb, writeGlb } from './lib/pack-glb.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

/** A model carries no notes of its own: whatever a modelling program left in `extras` is not for publishing. */
function assertClean(file, json) {
  if (/"extras"/.test(JSON.stringify(json))) throw new Error(`${file}: still has extras`);
}

for (const name of ['machine', 'can']) {
  const file = path.join(root, 'public', 'models', `${name}.glb`);
  const glb = readGlb(file);
  const before = fs.statSync(file).size;
  assertClean(file, glb.json);
  const packed = (glb.json.extensionsUsed ?? []).includes('EXT_meshopt_compression');
  if (check || packed) {
    console.log(`${name}.glb: ${before} bytes, ${packed ? 'packed' : 'not packed'}, sha256 ${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`);
    continue;
  }
  const merged = name === 'machine' ? mergeStatic(glb, { rootName: 'Vending_Machine', keep: MACHINE_KEEP }) : 0;
  const done = await compress(glb);
  assertClean(file, done.json);
  writeGlb(file, done.json, done.bin);
  const after = fs.statSync(file).size;
  console.log(`${name}.glb: ${before} -> ${after} bytes${merged ? `, ${merged} fixed parts merged` : ''}, sha256 ${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`);
  for (const [key, r] of Object.entries(done.report)) console.log(`  ${key}: ${r.bytes} -> ${r.packed} bytes, largest rounding error ${r.maxError.toExponential(2)}`);
}
