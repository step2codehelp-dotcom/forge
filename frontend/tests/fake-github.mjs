// An in-memory GitHub for tests: the REST endpoints Forge's engine/github.js uses, as a fetch function.
// Blob ids are real Git ids (so Forge's own blob ids match); tree and commit ids are made up but stable.
// Also served over HTTP by the live check's script, so the app can be tried without touching GitHub.
import { createHash } from 'node:crypto';

const sha1 = buf => createHash('sha1').update(buf).digest('hex');
const gitBlob = bytes => sha1(Buffer.concat([Buffer.from('blob ' + bytes.length + '\0'), bytes]));

export function createFakeGitHub(o) {
  const opts = o || {};
  const token = opts.token || 'test-token';
  const repos = new Map();
  const calls = [];
  let n = 0;
  const id = kind => sha1(kind + ':' + (++n)).slice(0, 40);

  function repoOf(owner, name) { return repos.get(owner + '/' + name); }
  function makeRepo(owner, name, o2) {
    const r = { owner: owner, name: name, private: !!(o2 && o2.private), default_branch: (o2 && o2.branch) || 'main', push: !(o2 && o2.readOnly),
      refs: {}, commits: {}, trees: {}, blobs: {} };
    repos.set(owner + '/' + name, r);
    return r;
  }
  function putBlob(r, bytes) { const s = gitBlob(bytes); r.blobs[s] = bytes; return s; }
  function putTree(r, map) {
    const keys = Object.keys(map).sort();
    const s = sha1('tree:' + keys.map(k => k + '=' + map[k].sha + ':' + map[k].mode).join('\n'));
    r.trees[s] = map;
    return s;
  }
  function putCommit(r, tree, parents, message) {
    const s = id('commit');
    r.commits[s] = { tree: tree, parents: parents, message: message };
    return s;
  }
  function isAncestor(r, anc, sha) {
    const seen = new Set(), stack = [sha];
    while (stack.length) {
      const c = stack.pop();
      if (c === anc) return true;
      if (!c || seen.has(c) || !r.commits[c]) continue;
      seen.add(c);
      stack.push(...r.commits[c].parents);
    }
    return false;
  }

  /** Make a repository with these files on its branch (no files: an empty repository). */
  function seed(owner, name, files, o2) {
    const r = makeRepo(owner, name, o2);
    if (files && Object.keys(files).length) commitFiles(owner, name, r.default_branch, files, [], 'Initial commit');
    return r;
  }
  /** Someone else commits on GitHub: these files written, these deleted. */
  function commitFiles(owner, name, branch, files, deleted, message) {
    const r = repoOf(owner, name), head = r.refs[branch];
    const map = head ? Object.assign({}, r.trees[r.commits[head].tree]) : {};
    Object.keys(files || {}).forEach(p => {
      const bytes = typeof files[p] === 'string' ? Buffer.from(files[p], 'utf8') : Buffer.from(files[p]);
      map[p] = { sha: putBlob(r, bytes), mode: '100644' };
    });
    (deleted || []).forEach(p => { delete map[p]; });
    r.refs[branch] = putCommit(r, putTree(r, map), head ? [head] : [], message || 'Change on GitHub');
    return r.refs[branch];
  }
  /** A branch's files as text. */
  function files(owner, name, branch) {
    const r = repoOf(owner, name), head = r.refs[branch || r.default_branch];
    if (!head) return null;
    const map = r.trees[r.commits[head].tree], out = {};
    Object.keys(map).forEach(p => { out[p] = r.blobs[map[p].sha].toString('utf8'); });
    return out;
  }

  const json = (status, body, headers) => new Response(body === undefined ? null : JSON.stringify(body), { status: status, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}) });
  const fail = (status, message) => json(status, { message: message });

  async function handle(url, init) {
    const u = new URL(url), method = (init && init.method) || 'GET';
    const auth = init && init.headers && (init.headers.Authorization || init.headers.authorization);
    const authed = auth === 'Bearer ' + token;
    calls.push(method + ' ' + u.pathname);
    if (auth && !authed) return fail(401, 'Bad credentials');
    if (u.hostname === 'raw.test') {
      const [owner, name, commit, ...rest] = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      const r = repoOf(owner, name);
      if (!r || r.private || !r.commits[commit]) return new Response('404: Not Found', { status: 404 });
      const e = r.trees[r.commits[commit].tree][rest.join('/')];
      return e ? new Response(r.blobs[e.sha], { status: 200 }) : new Response('404: Not Found', { status: 404 });
    }
    const body = init && init.body ? JSON.parse(init.body) : null;
    const p = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (p[0] === 'user' && p.length === 1) return authed ? json(200, { login: opts.login || 'tester' }) : fail(401, 'Requires authentication');
    if (p[0] === 'user' && p[1] === 'repos' && method === 'POST') {
      if (!authed) return fail(401, 'Requires authentication');
      if (opts.noCreate) return fail(403, 'Resource not accessible by personal access token');
      if (repoOf(opts.login || 'tester', body.name)) return json(422, { message: 'Repository creation failed.', errors: [{ code: 'custom', message: 'name already exists on this account' }] });
      const r = makeRepo(opts.login || 'tester', body.name, { private: body.private });
      return json(201, { name: r.name, full_name: r.owner + '/' + r.name, private: r.private, default_branch: r.default_branch, owner: { login: r.owner } });
    }
    if (p[0] !== 'repos') return fail(404, 'Not Found');
    const r = repoOf(p[1], p[2]);
    if (!r || (r.private && !authed)) return fail(404, 'Not Found');
    const rest = p.slice(3);
    if (!rest.length) return json(200, { name: r.name, full_name: r.owner + '/' + r.name, private: r.private, default_branch: r.default_branch, size: Object.keys(r.commits).length ? 10 : 0, permissions: authed ? { push: r.push, pull: true } : undefined });
    const empty = !Object.keys(r.commits).length;
    if (rest[0] === 'git' && rest[1] === 'ref' && rest[2] === 'heads') {
      if (empty) return fail(409, 'Git Repository is empty.');
      const b = rest.slice(3).join('/');
      return r.refs[b] ? json(200, { ref: 'refs/heads/' + b, object: { sha: r.refs[b], type: 'commit' } }) : fail(404, 'Not Found');
    }
    if (rest[0] === 'git' && rest[1] === 'commits' && method === 'GET') {
      const c = r.commits[rest[2]];
      return c ? json(200, { sha: rest[2], tree: { sha: c.tree }, parents: c.parents.map(s => ({ sha: s })), message: c.message }) : fail(404, 'Not Found');
    }
    if (rest[0] === 'git' && rest[1] === 'trees' && method === 'GET') {
      const t = r.trees[rest[2]];
      if (!t) return fail(404, 'Not Found');
      return json(200, { sha: rest[2], truncated: false, tree: Object.keys(t).sort().map(k => ({ path: k, type: 'blob', sha: t[k].sha, mode: t[k].mode, size: r.blobs[t[k].sha].length })) });
    }
    if (rest[0] === 'git' && rest[1] === 'blobs' && method === 'GET') {
      const b = r.blobs[rest[2]];
      return b ? json(200, { sha: rest[2], encoding: 'base64', content: b.toString('base64'), size: b.length }) : fail(404, 'Not Found');
    }
    if (!authed) return fail(401, 'Requires authentication');
    if (!r.push) return fail(403, 'Resource not accessible by personal access token');
    if (rest[0] === 'git' && rest[1] === 'trees' && method === 'POST') {
      if (empty) return fail(409, 'Git Repository is empty.');
      if (body.base_tree && !r.trees[body.base_tree]) return fail(422, 'Invalid tree info');
      const map = Object.assign({}, body.base_tree ? r.trees[body.base_tree] : {});
      for (const e of body.tree) {
        if (e.sha === null) { delete map[e.path]; continue; }
        if (typeof e.content === 'string') map[e.path] = { sha: putBlob(r, Buffer.from(e.content, 'utf8')), mode: e.mode };
        else if (r.blobs[e.sha]) map[e.path] = { sha: e.sha, mode: e.mode };
        else return fail(422, 'Invalid tree info');
      }
      return json(201, { sha: putTree(r, map) });
    }
    if (rest[0] === 'git' && rest[1] === 'commits' && method === 'POST') {
      if (!r.trees[body.tree] || body.parents.some(s => !r.commits[s])) return fail(422, 'Invalid commit');
      return json(201, { sha: putCommit(r, body.tree, body.parents, body.message) });
    }
    if (rest[0] === 'git' && rest[1] === 'refs' && rest[2] === 'heads' && method === 'PATCH') {
      const b = rest.slice(3).join('/');
      if (!r.refs[b]) return fail(422, 'Reference does not exist');
      if (!r.commits[body.sha]) return fail(422, 'Object does not exist');
      if (!body.force && !isAncestor(r, r.refs[b], body.sha)) return fail(422, 'Update is not a fast forward');
      r.refs[b] = body.sha;
      return json(200, { ref: 'refs/heads/' + b, object: { sha: body.sha } });
    }
    if (rest[0] === 'git' && rest[1] === 'refs' && method === 'POST') {
      const b = String(body.ref).replace(/^refs\/heads\//, '');
      if (r.refs[b]) return fail(422, 'Reference already exists');
      if (!r.commits[body.sha]) return fail(422, 'Object does not exist');
      r.refs[b] = body.sha;
      return json(201, { ref: body.ref, object: { sha: body.sha } });
    }
    if (rest[0] === 'contents' && method === 'PUT') {
      const path = rest.slice(1).join('/'), branch = body.branch || r.default_branch;
      if (empty) r.default_branch = branch;
      const head = r.refs[branch];
      const map = head ? Object.assign({}, r.trees[r.commits[head].tree]) : {};
      map[path] = { sha: putBlob(r, Buffer.from(body.content, 'base64')), mode: '100644' };
      r.refs[branch] = putCommit(r, putTree(r, map), head ? [head] : [], body.message);
      return json(201, { content: { path: path }, commit: { sha: r.refs[branch] } });
    }
    return fail(404, 'Not Found');
  }

  return {
    fetch: (url, init) => handle(String(url), init),
    handle: handle,
    seed: seed, commitFiles: commitFiles, files: files, repo: repoOf, calls: calls,
    base: 'https://api.test', raw: 'https://raw.test', token: token
  };
}
