// GitHub for Code projects: import a repository and push a project back, straight from the app to
// api.github.com with the person's own token (kept on their device, never sent to Forge's server).
//
// A project linked to a repository remembers where it came from (ws.git): the repository, the branch,
// the commit Forge last saw and each file's Git blob id at that commit (`base`). A push is one new commit
// on top of what is on GitHub now, never a force push:
//   * Forge writes the files it changed since then and deletes only files it had and deleted since.
//     Files it never had (images, files over its limits) are never touched.
//   * Changes made on GitHub to other files are kept, and brought into Forge after the push.
//   * When GitHub changed the same files, Forge pushes to a new branch instead and links a pull request.

import { cleanPath, decodeText, isSecretFile, pickFiles, skipReason } from './importer.js';

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';

/** "owner/repo", a github.com link (with /tree/branch/folder) or a clone URL, as { owner, repo, branch, path }. */
export function parseRepo(input) {
  let s = String(input || '').trim().replace(/^git\+/, '').replace(/^git@github\.com:/i, 'https://github.com/');
  if (!s) return null;
  // owner/repo, or owner/repo/tree/branch: the first part has no dot, so it is not a host name.
  if (!/:\/\//.test(s) && /^[\w-]+\/[\w.-]+(\/.*)?$/.test(s)) s = 'https://github.com/' + s;
  let u;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch (e) { return null; }
  if (!/^(www\.)?github\.com$/i.test(u.hostname)) return null;
  const parts = u.pathname.split('/').filter(Boolean).map(x => decodeURIComponent(x));
  if (parts.length < 2) return null;
  const owner = parts[0], repo = parts[1].replace(/\.git$/i, '');
  const name = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, rname = /^[\w.-]{1,100}$/;
  if (!name.test(owner) || !rname.test(repo) || repo === '.' || repo === '..') return null;
  const out = { owner: owner, repo: repo, branch: null, path: '' };
  if ((parts[2] === 'tree' || parts[2] === 'blob') && parts[3]) {
    out.branch = parts[3];
    out.path = cleanPath(parts.slice(4).join('/')) || '';
  }
  return out;
}

const refPath = b => b.split('/').map(encodeURIComponent).join('/');   // "forge/x" stays forge/x, as GitHub writes it
export const repoUrl = (r, branch) => 'https://github.com/' + r.owner + '/' + r.repo + (branch ? '/tree/' + refPath(branch) : '');

/** A repository name from a project title ("My Task App" -> "my-task-app"). */
export function repoName(title) {
  return String(title || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60) || 'forge-project';
}

/** Git's id for a file: SHA-1 of "blob <size>\0" and its bytes. */
export async function blobSha(text) {
  const body = new TextEncoder().encode(text);
  const head = new TextEncoder().encode('blob ' + body.length + '\0');
  const all = new Uint8Array(head.length + body.length);
  all.set(head); all.set(body, head.length);
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', all));
  return Array.from(d, b => b.toString(16).padStart(2, '0')).join('');
}

const b64 = text => {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = s => Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0));

export class GitHubError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code || ''; }
}

/** A small client for the endpoints Forge uses. `fetchImpl` and `base` are for tests. */
export function client(token, o) {
  const opts = o || {}, f = opts.fetch || ((...a) => fetch(...a)), base = opts.base || API, raw = opts.raw || RAW;
  async function call(method, path, body, okStatus) {
    const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try { res = await f(base + path, { method: method, headers: headers, body: body === undefined ? undefined : JSON.stringify(body) }); } catch (e) {
      throw new GitHubError('Couldn\'t reach GitHub. Check your connection and try again.', 0, 'offline');
    }
    if ((okStatus || []).includes(res.status)) return { status: res.status, data: null };
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (res.ok) return { status: res.status, data: data };
    const msg = (data && data.message) || ('HTTP ' + res.status);
    if (res.status === 401) throw new GitHubError('GitHub didn\'t accept the token: it is wrong, expired or was deleted. Paste a new one.', 401, 'token');
    if ((res.status === 403 || res.status === 429) && (res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(msg))) {
      const reset = +res.headers.get('x-ratelimit-reset');
      const mins = reset ? Math.max(1, Math.ceil((reset * 1000 - Date.now()) / 60000)) : 0;
      throw new GitHubError('GitHub\'s limit for ' + (token ? 'this token' : 'requests without a token') + ' is used up' + (mins ? ' for about ' + mins + ' minute' + (mins === 1 ? '' : 's') : '') +
        '.' + (token ? '' : ' Connect GitHub with a token to get a much higher limit.'), res.status, 'rate');
    }
    throw new GitHubError(msg, res.status, (data && data.errors && data.errors[0] && data.errors[0].code) || '');
  }
  const enc = s => s.split('/').map(encodeURIComponent).join('/');
  return {
    token: token,
    user: () => call('GET', '/user').then(r => r.data),
    repo: (owner, repo) => call('GET', '/repos/' + owner + '/' + repo).then(r => r.data),
    createRepo: (name, isPrivate, description) => call('POST', '/user/repos', { name: name, private: !!isPrivate, description: description || '', auto_init: false }).then(r => r.data),
    /** The commit a branch points at: its id, or null when there is no such branch, or 'empty' for a repository with no commits. */
    async head(owner, repo, branch) {
      try { return (await call('GET', '/repos/' + owner + '/' + repo + '/git/ref/heads/' + enc(branch))).data.object.sha; } catch (e) {
        if (e.status === 404) return null;
        if (e.status === 409) return 'empty';
        throw e;
      }
    },
    commit: (owner, repo, sha) => call('GET', '/repos/' + owner + '/' + repo + '/git/commits/' + sha).then(r => r.data),
    tree: (owner, repo, sha) => call('GET', '/repos/' + owner + '/' + repo + '/git/trees/' + sha + '?recursive=1').then(r => r.data),
    blob: (owner, repo, sha) => call('GET', '/repos/' + owner + '/' + repo + '/git/blobs/' + sha).then(r => r.data),
    createTree: (owner, repo, baseTree, entries) => call('POST', '/repos/' + owner + '/' + repo + '/git/trees', baseTree ? { base_tree: baseTree, tree: entries } : { tree: entries }).then(r => r.data),
    createCommit: (owner, repo, message, tree, parents) => call('POST', '/repos/' + owner + '/' + repo + '/git/commits', { message: message, tree: tree, parents: parents }).then(r => r.data),
    updateRef: (owner, repo, branch, sha) => call('PATCH', '/repos/' + owner + '/' + repo + '/git/refs/heads/' + enc(branch), { sha: sha, force: false }).then(r => r.data),
    createRef: (owner, repo, branch, sha) => call('POST', '/repos/' + owner + '/' + repo + '/git/refs', { ref: 'refs/heads/' + branch, sha: sha }).then(r => r.data),
    putFile: (owner, repo, path, text, message, branch) => call('PUT', '/repos/' + owner + '/' + repo + '/contents/' + enc(path), { message: message, content: b64(text), branch: branch }).then(r => r.data),
    /** A file's bytes from raw.githubusercontent.com (public repositories, no API limit). */
    async raw(owner, repo, sha, path) {
      const res = await f(raw + '/' + owner + '/' + repo + '/' + sha + '/' + enc(path));
      if (!res.ok) throw new GitHubError('Couldn\'t download ' + path + ' (HTTP ' + res.status + ').', res.status);
      return new Uint8Array(await res.arrayBuffer());
    }
  };
}

/** Blob ids of a commit's files under `root` (relative to it): { path: { sha, size } }. */
async function treeFiles(gh, r, commitSha, root) {
  const c = await gh.commit(r.owner, r.repo, commitSha);
  const t = await gh.tree(r.owner, r.repo, c.tree.sha);
  if (t.truncated) throw new GitHubError('This repository is too big for Forge to read (GitHub cut its file list short).', 0, 'too_big');
  const out = {}, pre = root ? root + '/' : '';
  (t.tree || []).forEach(e => {
    if (e.type !== 'blob' || (pre && !e.path.startsWith(pre))) return;
    out[e.path.slice(pre.length)] = { sha: e.sha, size: e.size, mode: e.mode };
  });
  return { tree: c.tree.sha, files: out };
}

/** The text of a blob: from raw.githubusercontent.com for a public repository, else from the API. */
async function blobText(gh, r, sha, commitSha, path, isPrivate) {
  if (!isPrivate) {
    try { return decodeText(await gh.raw(r.owner, r.repo, commitSha, path)); } catch (e) { if (!gh.token) throw e; }
  }
  const b = await gh.blob(r.owner, r.repo, sha);
  return decodeText(unb64(b.content));
}

/**
 * Import a repository (or one folder of it). Returns { title, files, skipped, link } where `link` is the
 * project's ws.git: the repository, branch, commit and each imported file's blob id.
 */
export async function importRepo(gh, target, o) {
  const opts = o || {};
  let info;
  try { info = await gh.repo(target.owner, target.repo); } catch (e) {
    if (e.status === 404) throw new GitHubError('Forge can\'t find ' + target.owner + '/' + target.repo + '. Check the link' + (gh.token ? ', and that your token can reach this repository.' : '. A private repository needs a GitHub token: connect GitHub first.'), 404, 'not_found');
    throw e;
  }
  const branch = target.branch || info.default_branch;
  const head = await gh.head(target.owner, target.repo, branch);
  if (head === 'empty') throw new GitHubError(target.owner + '/' + target.repo + ' has no files yet.', 409, 'empty');
  if (!head) throw new GitHubError(target.owner + '/' + target.repo + ' has no branch called ' + branch + '.', 404, 'no_branch');
  const root = target.path || '';
  const t = await treeFiles(gh, target, head, root);
  // A file GitHub can't hand over (gone, or LFS) is left out like a binary file; no connection stops the import.
  const read = p => blobText(gh, target, t.files[p].sha, head, (root ? root + '/' : '') + p, info.private).catch(e => { if (e.status >= 400) return null; throw e; });
  const entries = Object.keys(t.files).map(p => ({ path: p, size: t.files[p].size, read: () => read(p) }));
  if (!entries.length) throw new GitHubError(root ? 'The folder ' + root + ' has no files.' : 'The repository has no files.', 0, 'empty');
  const picked = await pickFiles(entries, { keepRoot: true, onProgress: opts.onProgress, concurrency: 8 });
  const base = {};
  for (const p of Object.keys(picked.files)) base[p] = t.files[p].sha;
  return {
    title: root ? root.split('/').pop() : info.name,
    files: picked.files, skipped: picked.skipped, private: !!info.private,
    link: { owner: target.owner, repo: target.repo, branch: branch, root: root, sha: head, base: base, at: Date.now() }
  };
}

/** The files Forge sends: never secret files or its own state. */
export function pushable(files) {
  const out = {};
  Object.keys(files || {}).forEach(p => {
    const c = cleanPath(p);
    if (!c || c.startsWith('.forge/') || isSecretFile(c.split('/').pop()) || skipReason(c, null) === 'dir' || typeof files[p] !== 'string') return;
    out[c] = files[p];
  });
  return out;
}

const stamp = d => d.toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');

/**
 * Work out a push without changing anything on GitHub.
 * o: { owner, repo, branch, link (ws.git or null), files (ws.files), newBranch }
 * Returns { r, branch, head, mode: 'same' | 'commit' | 'branch' | 'first', changes, deletes, pulls, conflicts, replaced, remote }.
 */
export async function planPush(gh, o) {
  const r = { owner: o.owner, repo: o.repo };
  const info = await gh.repo(r.owner, r.repo).catch(e => {
    if (e.status === 404) throw new GitHubError('Forge can\'t see ' + r.owner + '/' + r.repo + '. Check the name, and that your token can reach this repository.', 404, 'not_found');
    throw e;
  });
  if (info.permissions && info.permissions.push === false) throw new GitHubError('Your token can read ' + r.owner + '/' + r.repo + ' but not push to it. Give it "Contents: Read and write" for this repository.', 403, 'no_push');
  const link = o.link && o.link.owner === r.owner && o.link.repo === r.repo ? o.link : null;
  const branch = o.branch || (link && link.branch) || info.default_branch || 'main';
  const root = (link && link.root) || '';
  const local = pushable(o.files), localSha = {};
  for (const p of Object.keys(local)) localSha[p] = await blobSha(local[p]);
  const head = await gh.head(r.owner, r.repo, branch);
  const out = { r: r, info: info, branch: branch, root: root, head: head, local: local, localSha: localSha, linked: false, changes: [], deletes: [], pulls: [], conflicts: [], replaced: [], remote: null };
  if (head === 'empty') { out.mode = 'first'; out.changes = Object.keys(local); return out; }
  // A branch that is not there yet starts from the repository's main branch.
  const from = head || (await gh.head(r.owner, r.repo, info.default_branch));
  if (!from || from === 'empty') { out.mode = 'first'; out.changes = Object.keys(local); return out; }
  const remote = await treeFiles(gh, r, from, root);
  out.remote = remote; out.from = from;
  const base = (link && link.branch === branch && link.base) || null;
  if (!base) {
    // Not linked to this branch: add Forge's files on top, replace files with the same names, delete nothing.
    out.mode = head ? 'commit' : 'newbranch';
    Object.keys(local).forEach(p => {
      const rm = remote.files[p];
      if (!rm || rm.sha !== localSha[p]) out.changes.push(p);
      if (rm && rm.sha !== localSha[p]) out.replaced.push(p);
    });
    if (head && !out.changes.length) out.mode = 'same';
    return out;
  }
  const changed = Object.keys(local).filter(p => localSha[p] !== base[p]);
  const deleted = Object.keys(base).filter(p => local[p] == null);
  const moved = link.sha !== from;
  const remoteChanged = new Set();
  if (moved) {
    new Set(Object.keys(base).concat(Object.keys(remote.files))).forEach(p => {
      const was = base[p], now = remote.files[p] ? remote.files[p].sha : undefined;
      // A file GitHub has that Forge never took (too big, binary): not a change Forge cares about.
      if (was === undefined && now !== undefined && skipReason(p, remote.files[p].size)) return;
      if (was !== now) remoteChanged.add(p);
    });
  }
  // Both changed a file: a conflict, unless they made the same change.
  out.conflicts = changed.concat(deleted).filter(p => remoteChanged.has(p) && (remote.files[p] ? remote.files[p].sha : undefined) !== localSha[p]);
  out.linkSha = link.sha; out.linked = true;
  if (out.conflicts.length) {
    out.mode = 'branch';
    out.newBranch = o.newBranch || 'forge/' + stamp(new Date());
    out.changes = changed; out.deletes = deleted.filter(p => base[p] !== undefined);
    return out;
  }
  out.mode = 'commit';
  out.changes = changed.filter(p => !remote.files[p] || remote.files[p].sha !== localSha[p]);
  out.deletes = deleted.filter(p => remote.files[p]);
  // What GitHub changed and Forge did not: brought into Forge after the push.
  out.pulls = Array.from(remoteChanged).filter(p => !changed.includes(p) && !deleted.includes(p));
  if (!out.changes.length && !out.deletes.length) out.mode = 'same';
  return out;
}

const full = (root, p) => (root ? root + '/' + p : p);

/** Tree entries in batches of at most 200 files and about 2 MB, each built on the last. */
async function buildTree(gh, r, baseTree, entries) {
  let tree = baseTree, batch = [], size = 0;
  const flush = async () => { if (!batch.length) return; tree = (await gh.createTree(r.owner, r.repo, tree, batch)).sha; batch = []; size = 0; };
  for (const e of entries) {
    batch.push(e); size += e.content ? e.content.length : 0;
    if (batch.length >= 200 || size > 2000000) await flush();
  }
  await flush();
  return tree;
}

/**
 * Do a planned push. Returns { mode, branch, commit, url, compare, pushed, deleted, pulled: { files, deleted }, link }.
 * `pulled` holds what GitHub changed that Forge should take in; `link` is the project's new ws.git.
 */
export async function applyPush(gh, plan, message) {
  const r = plan.r, root = plan.root, msg = String(message || 'Update from Forge').slice(0, 2000);
  let parent = plan.from || null, baseTree = plan.remote ? plan.remote.tree : null, branch = plan.branch;
  const write = plan.changes.slice(), remoteFiles = plan.remote ? Object.assign({}, plan.remote.files) : {};
  if (plan.mode === 'same') {
    return { mode: 'same', branch: branch, commit: plan.from, url: repoUrl(r, branch), pushed: 0, deleted: 0, pulled: await pullFiles(gh, plan), link: linkAfter(plan, branch, plan.from) };
  }
  if (plan.mode === 'first') {
    // A repository with no commits has no tree to build on: its first file goes in through the contents API.
    const first = write.shift() || 'README.md';
    const text = plan.local[first] != null ? plan.local[first] : '# ' + r.repo + '\n';
    const put = await gh.putFile(r.owner, r.repo, full(root, first), text, msg, branch);
    parent = put.commit.sha;
    if (!write.length) return done(parent, 1);
    const c = await gh.commit(r.owner, r.repo, parent);
    baseTree = c.tree.sha;
  }
  if (plan.mode === 'branch') {
    // Start the new branch where Forge's copy came from, so the pull request shows only Forge's changes.
    let start = plan.linkSha || null;
    if (start) { try { baseTree = (await gh.commit(r.owner, r.repo, start)).tree.sha; } catch (e) { start = null; } }
    if (!start) start = plan.from;
    parent = start;
    branch = plan.newBranch;
  }
  const entries = write.map(p => ({ path: full(root, p), mode: (remoteFiles[p] && remoteFiles[p].mode === '100755') ? '100755' : '100644', type: 'blob', content: plan.local[p] }))
    .concat(plan.deletes.map(p => ({ path: full(root, p), mode: '100644', type: 'blob', sha: null })));
  const tree = await buildTree(gh, r, baseTree, entries);
  const commit = await gh.createCommit(r.owner, r.repo, msg, tree, parent ? [parent] : []);
  if (plan.mode === 'branch' || plan.mode === 'newbranch' || plan.head === null) {
    if (plan.mode === 'newbranch') branch = plan.branch;
    await gh.createRef(r.owner, r.repo, branch, commit.sha);
  } else {
    try { await gh.updateRef(r.owner, r.repo, branch, commit.sha); } catch (e) {
      if (e.status === 422 || e.status === 409) throw new GitHubError('Someone pushed to ' + branch + ' while Forge was pushing. Push again.', e.status, 'moved');
      throw e;
    }
  }
  return done(commit.sha, write.length + (plan.mode === 'first' ? 1 : 0));

  async function done(sha, pushed) {
    const pulled = plan.mode === 'commit' ? await pullFiles(gh, plan) : { files: {}, deleted: [] };
    return {
      mode: plan.mode, branch: branch, commit: sha, pushed: pushed, deleted: plan.deletes.length, pulled: pulled,
      url: repoUrl(r, branch), commitUrl: 'https://github.com/' + r.owner + '/' + r.repo + '/commit/' + sha,
      compare: plan.mode === 'branch' ? 'https://github.com/' + r.owner + '/' + r.repo + '/compare/' + refPath(plan.branch) + '...' + refPath(branch) + '?expand=1' : null,
      link: linkAfter(plan, branch, sha, pulled)
    };
  }
}

/** What GitHub changed that Forge did not: the new text of those files, and the ones GitHub deleted. */
async function pullFiles(gh, plan) {
  const out = { files: {}, deleted: [] };
  if (!plan.pulls || !plan.pulls.length) return out;
  for (const p of plan.pulls) {
    const rm = plan.remote.files[p];
    if (!rm) { out.deleted.push(p); continue; }
    if (skipReason(p, rm.size)) continue;
    const text = await blobText(gh, plan.r, rm.sha, plan.from, full(plan.root, p), plan.info && plan.info.private);
    if (text != null) out.files[p] = text;
  }
  return out;
}

/** The project's ws.git after a push: every file Forge now holds, with its blob id on GitHub. */
function linkAfter(plan, branch, sha, pulled) {
  const base = Object.assign({}, plan.localSha);
  if (pulled) {
    Object.keys(pulled.files).forEach(p => { base[p] = plan.remote.files[p].sha; });
    pulled.deleted.forEach(p => { delete base[p]; });
  }
  return { owner: plan.r.owner, repo: plan.r.repo, branch: branch, root: plan.root, sha: sha, base: base, at: Date.now() };
}

/** A short commit message from what was asked for since the last push. */
export function commitMessage(requests, fallback) {
  const list = (requests || []).map(s => String(s || '').split('\n')[0].trim()).filter(Boolean);
  if (!list.length) return fallback || 'Update from Forge';
  const first = list[list.length - 1].replace(/\s+/g, ' ');
  const head = first.length > 68 ? first.slice(0, 67).trimEnd() + '…' : first;
  return list.length === 1 ? head : head + '\n\nAlso:\n' + list.slice(0, -1).reverse().slice(0, 8).map(x => '- ' + x.slice(0, 100)).join('\n');
}
