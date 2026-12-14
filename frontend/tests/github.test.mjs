// Import from a ZIP file or GitHub, and push to GitHub, against an in-memory GitHub (tests/fake-github.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { createFakeGitHub } from './fake-github.mjs';
import { parseRepo, repoName, blobSha, client, importRepo, planPush, applyPush, pushable, commitMessage } from '../src/engine/github.js';
import { filesFromZip, skippedNote, isSecretFile, cleanPath, firstFile, LIMITS } from '../src/engine/importer.js';

const setup = o => {
  const fake = createFakeGitHub(o);
  const gh = client(fake.token, { fetch: fake.fetch, base: fake.base, raw: fake.raw });
  const anon = client(null, { fetch: fake.fetch, base: fake.base, raw: fake.raw });
  return { fake, gh, anon };
};
const push = async (gh, o, message) => applyPush(gh, await planPush(gh, o), message);

test('repository links are read in every usual form', () => {
  assert.deepEqual(parseRepo('octocat/Spoon-Knife'), { owner: 'octocat', repo: 'Spoon-Knife', branch: null, path: '' });
  assert.deepEqual(parseRepo('octo/site/tree/dev'), { owner: 'octo', repo: 'site', branch: 'dev', path: '' });
  assert.deepEqual(parseRepo('https://github.com/octocat/Spoon-Knife.git'), { owner: 'octocat', repo: 'Spoon-Knife', branch: null, path: '' });
  assert.deepEqual(parseRepo('github.com/a-b/c.d/tree/dev/apps/web/'), { owner: 'a-b', repo: 'c.d', branch: 'dev', path: 'apps/web' });
  assert.deepEqual(parseRepo('git@github.com:me/app.git'), { owner: 'me', repo: 'app', branch: null, path: '' });
  assert.deepEqual(parseRepo('https://github.com/me/app/blob/main/README.md').branch, 'main');
  for (const bad of ['', 'me', 'https://gitlab.com/me/app', 'https://github.com/me', 'https://github.com/-x-/app?x', 'not a link at all', 'https://github.com/me/..']) assert.equal(parseRepo(bad), null, bad);
  assert.equal(repoName('My Task App!'), 'my-task-app');
  assert.equal(repoName('…'), 'forge-project');
});

test('import rules leave out build output, binaries and secrets', async () => {
  assert.ok(isSecretFile('.env') && isSecretFile('.env.local') && isSecretFile('id_rsa') && isSecretFile('server.pem'));
  assert.ok(!isSecretFile('.env.example') && !isSecretFile('env.js'));
  assert.equal(cleanPath('../etc/passwd'), null);
  assert.equal(cleanPath('a\\b//c.txt'), 'a/b/c.txt');
  const zip = new JSZip();
  zip.file('my-app-main/README.md', '# My app\n');
  zip.file('my-app-main/src/App.jsx', 'export default () => null;\n');
  zip.file('my-app-main/.env', 'SECRET=1\n');
  zip.file('my-app-main/.env.example', 'SECRET=\n');
  zip.file('my-app-main/node_modules/x/index.js', 'x');
  zip.file('my-app-main/logo.png', new Uint8Array([137, 80, 78, 71, 0, 1]));
  zip.file('my-app-main/data.bin2', new Uint8Array([1, 0, 2, 3]));   // binary without a telling name
  zip.file('my-app-main/big.txt', 'x'.repeat(LIMITS.fileBytes + 1));
  const r = await filesFromZip(await zip.generateAsync({ type: 'uint8array' }), JSZip);
  assert.deepEqual(Object.keys(r.files).sort(), ['.env.example', 'README.md', 'src/App.jsx']);
  assert.equal(r.root, 'my-app-main/', 'the folder a GitHub ZIP wraps everything in is taken off');
  assert.deepEqual(r.skipped, { dir: 1, secret: 1, binary: 2, large: 1, limit: 0 });
  assert.match(skippedNote(r.skipped), /2 binary files .*1 secret file such as \.env, 1 file over 500 KB/);
  assert.equal(firstFile(r.files), 'README.md');
  await assert.rejects(filesFromZip(new Uint8Array([1, 2, 3]), JSZip), /not a ZIP file/);
  // Over the limit: the project's own files first, the rest counted.
  const many = new JSZip();
  for (let i = 0; i < LIMITS.files + 20; i++) many.file('tests/t' + i + '.js', 'x');
  many.file('index.html', '<h1>Hi</h1>');
  const m = await filesFromZip(await many.generateAsync({ type: 'uint8array' }), JSZip);
  assert.equal(Object.keys(m.files).length, LIMITS.files);
  assert.ok(m.files['index.html'] != null, 'the page is kept, extra test files are dropped');
  assert.equal(m.skipped.limit, 21);
});

test('a public repository imports without a token, a private one needs it', async () => {
  const { fake, gh, anon } = setup();
  fake.seed('octo', 'site', { 'README.md': '# Site\n', 'index.html': '<h1>Hi</h1>\r\n', 'img/logo.png': 'PNG', '.env': 'KEY=1', 'web/app.js': 'go()' });
  const r = await importRepo(anon, parseRepo('octo/site'));
  assert.deepEqual(Object.keys(r.files).sort(), ['README.md', 'index.html', 'web/app.js']);
  assert.equal(r.files['index.html'], '<h1>Hi</h1>\r\n', 'line endings are kept, so the blob ids match');
  assert.equal(r.link.base['index.html'], await blobSha('<h1>Hi</h1>\r\n'));
  assert.equal(r.link.branch, 'main');
  assert.ok(!fake.calls.some(c => c.includes('/git/blobs/')), 'public files come from raw, not the API');
  const sub = await importRepo(anon, parseRepo('github.com/octo/site/tree/main/web'));
  assert.deepEqual(sub.files, { 'app.js': 'go()' });
  assert.equal(sub.link.root, 'web');
  assert.equal(sub.title, 'web');
  fake.seed('octo', 'secret', { 'a.txt': 'private' }, { private: true });
  await assert.rejects(importRepo(anon, parseRepo('octo/secret')), /private repository needs a GitHub token/);
  assert.deepEqual((await importRepo(gh, parseRepo('octo/secret'))).files, { 'a.txt': 'private' });
  await assert.rejects(importRepo(anon, parseRepo('octo/nothing')), /can't find octo\/nothing/);
  fake.seed('octo', 'empty', {});
  await assert.rejects(importRepo(anon, parseRepo('octo/empty')), /has no files yet/);
  await assert.rejects(importRepo(anon, parseRepo('octo/site/tree/dev')), /no branch called dev/);
});

test('the first push fills an empty repository', async () => {
  const { fake, gh } = setup();
  fake.seed('tester', 'app', {});
  const files = { 'index.html': '<h1>App</h1>', 'README.md': '# App\n', '.env': 'KEY=secret', 'src/a.js': 'a()' };
  const res = await push(gh, { owner: 'tester', repo: 'app', files: files }, 'First version');
  assert.equal(res.mode, 'first');
  assert.deepEqual(fake.files('tester', 'app', 'main'), { 'index.html': '<h1>App</h1>', 'README.md': '# App\n', 'src/a.js': 'a()' }, '.env is never pushed');
  assert.equal(res.link.branch, 'main');
  assert.deepEqual(Object.keys(res.link.base).sort(), ['README.md', 'index.html', 'src/a.js']);
  assert.equal(res.url, 'https://github.com/tester/app/tree/main');
});

test('a linked project pushes its changes and deletes only files it had', async () => {
  const { fake, gh, anon } = setup();
  fake.seed('tester', 'site', { 'index.html': 'v1', 'style.css': 'a{}', 'old.js': 'old()', 'logo.png': 'PNG' });
  const imp = await importRepo(anon, parseRepo('tester/site'));
  const files = Object.assign({}, imp.files, { 'index.html': 'v2', 'new.js': 'n()' });
  delete files['old.js'];
  const res = await push(gh, { owner: 'tester', repo: 'site', files: files, link: imp.link }, 'Change the page');
  assert.equal(res.mode, 'commit');
  assert.equal(res.pushed, 2);
  assert.equal(res.deleted, 1);
  assert.deepEqual(fake.files('tester', 'site', 'main'), { 'index.html': 'v2', 'style.css': 'a{}', 'new.js': 'n()', 'logo.png': 'PNG' }, 'the image Forge never had stays');
  // Nothing changed since: no new commit.
  const before = fake.repo('tester', 'site').refs.main;
  const again = await push(gh, { owner: 'tester', repo: 'site', files: files, link: res.link });
  assert.equal(again.mode, 'same');
  assert.equal(fake.repo('tester', 'site').refs.main, before);
});

test('changes made on GitHub to other files are kept and brought in', async () => {
  const { fake, gh, anon } = setup();
  fake.seed('tester', 'site', { 'index.html': 'v1', 'style.css': 'a{}', 'notes.md': 'n1' });
  const imp = await importRepo(anon, parseRepo('tester/site'));
  fake.commitFiles('tester', 'site', 'main', { 'style.css': 'b{}', 'added.md': 'from GitHub' }, ['notes.md']);
  const files = Object.assign({}, imp.files, { 'index.html': 'v2' });
  const plan = await planPush(gh, { owner: 'tester', repo: 'site', files: files, link: imp.link });
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.pulls.sort(), ['added.md', 'notes.md', 'style.css']);
  const res = await applyPush(gh, plan, 'Page v2');
  assert.deepEqual(fake.files('tester', 'site', 'main'), { 'index.html': 'v2', 'style.css': 'b{}', 'added.md': 'from GitHub' });
  assert.deepEqual(res.pulled.files, { 'style.css': 'b{}', 'added.md': 'from GitHub' });
  assert.deepEqual(res.pulled.deleted, ['notes.md']);
  assert.deepEqual(Object.keys(res.link.base).sort(), ['added.md', 'index.html', 'style.css']);
});

test('when GitHub changed the same file, Forge pushes to a new branch for a pull request', async () => {
  const { fake, gh, anon } = setup();
  fake.seed('tester', 'site', { 'index.html': 'v1', 'style.css': 'a{}' });
  const imp = await importRepo(anon, parseRepo('tester/site'));
  const theirs = fake.commitFiles('tester', 'site', 'main', { 'index.html': 'their v2' });
  const files = Object.assign({}, imp.files, { 'index.html': 'my v2' });
  const plan = await planPush(gh, { owner: 'tester', repo: 'site', files: files, link: imp.link, newBranch: 'forge/test' });
  assert.deepEqual(plan.conflicts, ['index.html']);
  const res = await applyPush(gh, plan, 'My page');
  assert.equal(res.mode, 'branch');
  assert.equal(res.branch, 'forge/test');
  assert.equal(fake.repo('tester', 'site').refs.main, theirs, 'main is not touched');
  assert.deepEqual(fake.files('tester', 'site', 'forge/test'), { 'index.html': 'my v2', 'style.css': 'a{}' });
  assert.equal(res.compare, 'https://github.com/tester/site/compare/main...forge/test?expand=1');
  assert.equal(res.link.branch, 'forge/test', 'the next push updates the pull request');
  // The same change on both sides is no conflict.
  const { fake: f2, gh: g2, anon: a2 } = setup();
  f2.seed('t', 's', { 'a.txt': '1' });
  const i2 = await importRepo(a2, parseRepo('t/s'));
  f2.commitFiles('t', 's', 'main', { 'a.txt': '2' });
  const p2 = await planPush(g2, { owner: 't', repo: 's', files: { 'a.txt': '2' }, link: i2.link });
  assert.equal(p2.mode, 'same');
});

test('a project pushed to a repository it is not linked to adds its files and deletes nothing', async () => {
  const { fake, gh } = setup();
  fake.seed('tester', 'blog', { 'README.md': '# Blog (from GitHub)\n', 'LICENSE': 'MIT' });
  const plan = await planPush(gh, { owner: 'tester', repo: 'blog', files: { 'README.md': '# Mine\n', 'index.html': 'x' } });
  assert.equal(plan.mode, 'commit');
  assert.deepEqual(plan.replaced, ['README.md']);
  await applyPush(gh, plan, 'Add Forge project');
  assert.deepEqual(fake.files('tester', 'blog', 'main'), { 'README.md': '# Mine\n', 'LICENSE': 'MIT', 'index.html': 'x' });
  // A branch that does not exist yet starts from the main branch.
  const nb = await push(gh, { owner: 'tester', repo: 'blog', branch: 'forge-try', files: { 'index.html': 'y' } });
  assert.equal(nb.branch, 'forge-try');
  assert.deepEqual(fake.files('tester', 'blog', 'forge-try'), { 'README.md': '# Mine\n', 'LICENSE': 'MIT', 'index.html': 'y' });
});

test('a folder of a repository pushes back into that folder', async () => {
  const { fake, gh, anon } = setup();
  fake.seed('tester', 'mono', { 'apps/web/index.html': 'w1', 'apps/api/main.py': 'p1', 'README.md': 'root' });
  const imp = await importRepo(anon, parseRepo('tester/mono/tree/main/apps/web'));
  await push(gh, { owner: 'tester', repo: 'mono', files: { 'index.html': 'w2', 'app.js': 'a' }, link: imp.link });
  assert.deepEqual(fake.files('tester', 'mono', 'main'), { 'apps/web/index.html': 'w2', 'apps/web/app.js': 'a', 'apps/api/main.py': 'p1', 'README.md': 'root' });
});

test('clear errors for tokens and repositories', async () => {
  const { fake, gh } = setup();
  fake.seed('tester', 'ro', { 'a.txt': '1' }, { readOnly: true });
  await assert.rejects(planPush(gh, { owner: 'tester', repo: 'ro', files: { 'a.txt': '2' } }), e => e.code === 'no_push' && /can read tester\/ro but not push to it/.test(e.message));
  await assert.rejects(planPush(gh, { owner: 'tester', repo: 'none', files: {} }), /can't see tester\/none/);
  const bad = client('wrong', { fetch: fake.fetch, base: fake.base, raw: fake.raw });
  await assert.rejects(bad.user(), /didn't accept the token/);
  assert.equal((await gh.user()).login, 'tester');
  const rate = client(null, { fetch: async () => new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) } }), base: fake.base });
  await assert.rejects(rate.repo('a', 'b'), /limit for requests without a token is used up for about 10 minutes/);
  const off = client(null, { fetch: async () => { throw new TypeError('Failed to fetch'); }, base: fake.base });
  await assert.rejects(off.repo('a', 'b'), /Couldn't reach GitHub/);
  const made = await gh.createRepo('fresh', true);
  assert.equal(made.full_name, 'tester/fresh');
  assert.equal(fake.repo('tester', 'fresh').private, true);
});

test('pushable files and commit messages', () => {
  assert.deepEqual(Object.keys(pushable({ 'a.js': 'a', '.env': 'x', '.forge/workspace.json': '{}', 'node_modules/x.js': 'x', 'keys/id_rsa': 'k', 'b/.env.example': 'E=' })).sort(), ['a.js', 'b/.env.example']);
  assert.equal(commitMessage([]), 'Update from Forge');
  assert.equal(commitMessage(['Add a dark mode toggle\nwith more']), 'Add a dark mode toggle');
  assert.equal(commitMessage(['Build a todo app', 'Add filters', 'Make the header blue']), 'Make the header blue\n\nAlso:\n- Add filters\n- Build a todo app');
  assert.ok(commitMessage(['x'.repeat(200)]).length <= 68);
});
