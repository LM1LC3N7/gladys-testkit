import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { caught, memoryLogger, mutate, sdkTesting, withMutation } from '../index.mjs';

const tinyRepo = () => {
  const repo = mkdtempSync(join(tmpdir(), 'tiny-'));
  mkdirSync(join(repo, 'src'));
  mkdirSync(join(repo, 'test'));
  writeFileSync(join(repo, 'package.json'), '{"type":"module"}');
  writeFileSync(join(repo, 'src/bound.js'), 'export const bound = (v) => Math.min(v, 30);\n');
  writeFileSync(
    join(repo, 'test/bound.test.js'),
    "import { test } from 'node:test';\nimport assert from 'node:assert';\nimport { bound } from '../src/bound.js';\n" +
      "test('bound', () => assert.equal(bound(40), 30));\n",
  );
  return repo;
};

test('a mutation the tests catch, one they do not; the repo is untouched', async (t) => {
  const repo = tinyRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const before = readFileSync(join(repo, 'src/bound.js'), 'utf8');
  assert.equal(await caught(repo, { file: 'src/bound.js', from: 'Math.min', to: 'Math.max' }, ['test/*.test.js']), true);
  assert.equal(await caught(repo, { file: 'src/bound.js', from: /\(v\)/, to: '(w, v = w)' }, ['test/*.test.js']), false);
  assert.equal(readFileSync(join(repo, 'src/bound.js'), 'utf8'), before);
  let seen;
  await withMutation(repo, [], (dir) => {
    seen = dir;
    assert.ok(existsSync(join(dir, 'test/bound.test.js')));
  });
  assert.equal(existsSync(seen), false);
});

test('mutate: exactly one match, or an error', (t) => {
  const repo = tinyRepo();
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const file = join(repo, 'src/bound.js');
  assert.throws(() => mutate(file, 'absent', 'x'), /0 matches/);
  assert.throws(() => mutate(file, /v/g, 'x'), /2 matches/);
  mutate(file, '30', '31');
  assert.match(readFileSync(file, 'utf8'), /31/);
});

test('memoryLogger keeps the lines', () => {
  const logger = memoryLogger();
  logger.warn('hub', new Error('down'));
  assert.deepEqual(logger.lines, ['warn hub down']);
});

const REPO = process.env.TESTKIT_SDK_FROM ?? '/home/claude/code/integrations/gladys-atag';
const hasSdk = existsSync(join(REPO, 'node_modules/@gladysassistant/integration-sdk'));

test('sdkTesting finds the fake Gladys of a repo', { skip: !hasSdk && `no SDK in ${REPO}` }, async () => {
  const { createFakeGladys } = await sdkTesting(REPO);
  const gladys = createFakeGladys({ selector: 'demo', config: { host: 'x' } });
  assert.equal(typeof gladys.connect, 'function');
});
