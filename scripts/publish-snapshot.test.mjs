import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { publishSnapshot } from './publish-snapshot.mjs';

const env = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ajetsfan-publish-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const remote = path.join(root, 'remote.git'), teammate = path.join(root, 'teammate'), runner = path.join(root, 'runner');
  git(root, 'init', '-q', '--bare', '-b', 'master', remote);
  const identify = (cwd) => {
    git(cwd, 'config', 'user.name', 'Test');
    git(cwd, 'config', 'user.email', 'test@example.com');
    git(cwd, 'config', 'commit.gpgsign', 'false');
  };
  git(root, 'clone', '-q', remote, teammate);
  identify(teammate);
  git(teammate, 'checkout', '-q', '-B', 'master');
  const land = async (file, text) => {
    await writeFile(path.join(teammate, file), text);
    git(teammate, 'add', '.');
    git(teammate, 'commit', '-q', '-m', `Change ${file}`);
    git(teammate, 'push', '-q', 'origin', 'master');
    return git(teammate, 'rev-parse', 'HEAD');
  };
  await land('data.json', 'old');
  // The workflow's checkout has only the latest commit. A file URL is needed for a shallow local clone.
  git(root, 'clone', '-q', '--depth', '1', `file://${remote}`, runner);
  identify(runner);
  await writeFile(path.join(runner, 'data.json'), 'refreshed');
  git(runner, 'add', '.');
  const publish = (options = {}) => publishSnapshot({ branch: 'master', message: 'data: refresh', cwd: runner, log: () => {}, recheck: () => {}, ...options });
  const published = (ref, file) => git(remote, 'show', `${ref}:${file}`);
  return { remote, runner, land, publish, published };
}

test('publishes without repeating checks when nothing else landed', async (t) => {
  const { remote, publish, published } = await fixture(t);
  let rechecks = 0;
  const result = publish({ recheck: () => rechecks++ });
  assert.equal(result.attempts, 1);
  assert.equal(rechecks, 0);
  assert.equal(git(remote, 'rev-parse', 'master'), result.commit);
  assert.equal(published('master', 'data.json'), 'refreshed');
});

test('keeps a change that landed during the checks and rechecks the combination before pushing', async (t) => {
  const { remote, runner, land, publish, published } = await fixture(t);
  const landed = await land('page.txt', 'new page');
  let seen;
  const result = publish({ recheck: () => { seen = [git(runner, 'show', 'HEAD:page.txt'), git(runner, 'show', 'HEAD:data.json'), git(remote, 'rev-parse', 'master')]; } });
  assert.deepEqual(seen, ['new page', 'refreshed', landed]);
  assert.equal(result.attempts, 2);
  assert.equal(git(remote, 'rev-parse', 'master^'), landed);
  assert.equal(published('master', 'page.txt'), 'new page');
  assert.equal(published('master', 'data.json'), 'refreshed');
  assert.equal(await readFile(path.join(runner, 'data.json'), 'utf8'), 'refreshed');
});

test('publishes nothing when the combination fails its checks', async (t) => {
  const { remote, land, publish } = await fixture(t);
  const landed = await land('page.txt', 'new page');
  assert.throws(() => publish({ recheck: () => { throw new Error('build failed'); } }), /build failed/);
  assert.equal(git(remote, 'rev-parse', 'master'), landed);
});

test('never overwrites a landed change to the same data', async (t) => {
  const { remote, land, publish, published } = await fixture(t);
  const landed = await land('data.json', 'corrected by hand');
  assert.throws(() => publish(), /conflicts with/);
  assert.equal(git(remote, 'rev-parse', 'master'), landed);
  assert.equal(published('master', 'data.json'), 'corrected by hand');
});

test('stops after its attempts when the branch keeps moving', async (t) => {
  const { remote, land, publish } = await fixture(t);
  let latest = await land('page.txt', '0');
  const queue = [];
  const teammate = path.join(path.dirname(remote), 'teammate');
  const landSync = (text) => {
    git(teammate, 'commit', '-q', '--allow-empty', '-m', text);
    git(teammate, 'push', '-q', 'origin', 'master');
    return git(teammate, 'rev-parse', 'HEAD');
  };
  assert.throws(() => publish({ attempts: 3, recheck: () => { latest = landSync(`${queue.push(1)}`); } }), /kept moving.*3 attempts/);
  assert.equal(queue.length, 2);
  assert.equal(git(remote, 'rev-parse', 'master'), latest);
});

test('reports a push refused for another reason without retrying', async (t) => {
  const { remote, publish } = await fixture(t);
  await writeFile(path.join(remote, 'hooks', 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  let rechecks = 0;
  assert.throws(() => publish({ recheck: () => rechecks++ }), /git push/);
  assert.equal(rechecks, 0);
});
