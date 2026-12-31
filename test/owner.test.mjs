// The tests are the template's, not the sample's: an owner who has replaced content/ with one
// project and a neon sign of their own still has every test pass.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { drawAll } from '../scripts/make-cans.mjs';
import { quiet, repo } from './helpers.mjs';

// The copy runs these tests too; there this one stands aside, or it would copy itself for ever.
test('with content/ replaced by one project and a neon sign of its own, every test passes', { skip: !!process.env.VENDING_TESTS_IN_COPY }, async (t) => {
  fs.mkdirSync(path.join(repo, 'test', '.tmp'), { recursive: true });
  const root = fs.mkdtempSync(path.join(repo, 'test', '.tmp', 'owner-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const name of ['index.html', 'vite.config.ts', 'tsconfig.json', 'package.json', 'config', 'src', 'public', 'scripts', 'fonts']) fs.cpSync(path.join(repo, name), path.join(root, name), { recursive: true });
  fs.mkdirSync(path.join(root, 'test'));
  for (const name of fs.readdirSync(path.join(repo, 'test'))) if (name.endsWith('.mjs')) fs.copyFileSync(path.join(repo, 'test', name), path.join(root, 'test', name));
  fs.mkdirSync(path.join(root, 'content'));
  fs.writeFileSync(
    path.join(root, 'content', 'site.json'),
    JSON.stringify({
      name: 'Lina Chen',
      neon: ['Open late', 'Come in'],
      tagline: 'One thing, made well.',
      about: ['I make one thing at a time.'],
      contact: [{ label: 'Email', value: 'lina@example.com', href: 'mailto:lina@example.com' }],
      qr: { url: 'https://example.com/lina' },
    }),
  );
  fs.writeFileSync(
    path.join(root, 'content', 'projects.json'),
    JSON.stringify([{ slug: 'kettle', title: 'Kettle', category: 'Tea timer', question: 'Is it ready yet?', problem: 'Tea left too long is a small sadness, every day.', description: 'Kettle is a timer that knows how long each tea takes.', can: { layout: 'bigtype', colors: ['#20302a', '#e9d8a6'] } }]),
  );
  await drawAll({ root, log: quiet });
  const tests = fs.readdirSync(path.join(root, 'test')).filter((name) => name.endsWith('.test.mjs')).map((name) => path.join('test', name));
  // A test run of its own, not a part of this one: Node passes NODE_TEST_CONTEXT down, and with it a run reports nothing.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const ran = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...tests], { cwd: root, encoding: 'utf8', env: { ...env, VENDING_TESTS_IN_COPY: '1' } });
  assert.equal(ran.status, 0, ran.stdout.split('\n').filter((line) => /✖|not ok|failing|Error/.test(line)).slice(0, 30).join('\n') || ran.stdout.slice(-3000) + ran.stderr);
  assert.match(ran.stdout, /ℹ fail 0/);
  assert.match(ran.stdout, /ℹ pass [1-9]\d+/);
  assert.match(ran.stdout, /ℹ skipped 1\b/, 'only this test stands aside in the copy');
});
