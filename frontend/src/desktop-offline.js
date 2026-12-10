// Forge for Windows, signed in (plan task 39): a copy of the account's chats, messages and project
// files in the desktop app's local SQLite database, so Forge opens offline with everything, even
// projects too big for browser storage (WebView2 gives a page only a few MB there).
//
// - Every chat, message and project version the Forge server accepts is written to the local
//   database too, in order, in the background. Only what the server has is copied, so the copy
//   never disagrees with it. Changes made offline wait in browser storage (sync.js) as before and
//   are copied once the server has them.
// - When Forge starts online, sync.js loads everything from the server; chats whose copy is
//   missing or out of date are written here then (`keepCopy.chat`), and chats deleted elsewhere go.
// - When Forge starts offline and browser storage has no copy, sync.js reads the chats from here
//   (`keepCopy.local`). Version history and run lists fall back to it when the server can't be reached.
// The local data is kept per account (desktop.app.useAccount). In a browser the API is unchanged.
import desktop from './desktop.js';

const STATUS = { invalid: 400, forbidden: 403, blocked: 403, not_found: 404, too_large: 413 };

// Fast change detector (not for security), as in sync.js.
function hash(str) {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ c, 2246822519) ^ (b >>> 15);
  }
  return (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36) + '.' + str.length.toString(36);
}

/**
 * serverApi: api.js. user: the signed-in user. opts (tests only): { D, store }.
 * Returns an API with the same methods: writes go to the server and then to the copy, reads
 * fall back to the copy when the server can't be reached, and `keepCopy` is what sync.js uses.
 */
export function withOfflineCopy(serverApi, user, opts) {
  const o = opts || {};
  const D = o.D || desktop;
  if (!D.isDesktop || !user || !user.id || user.local) return serverApi;
  const st = o.store || (typeof localStorage !== 'undefined' ? localStorage : null);
  const db = D.db;
  const COPIED = 'forge.copied.' + user.id;   // chat id -> hash of what was last copied (no content)

  let ready = null;
  const useAccount = () => ready || (ready = D.app.useAccount(user.id));
  async function local(fn) {
    await useAccount();
    try { return await fn(); } catch (e) {
      const err = new Error((e && e.message) || String(e));
      err.status = STATUS[e && e.code] || 500; err.code = e && e.code; err.offline = false;
      throw err;
    }
  }
  // Copies run one after another, after the server answered; a failed copy is only a missing
  // copy (the next online start fills it in), never an error for the app.
  let chain = Promise.resolve();
  let warned = false;
  function copy(fn) {
    chain = chain.then(() => local(fn)).catch(e => {
      if (!warned && typeof console !== 'undefined') { warned = true; console.warn('Forge couldn\'t update the offline copy: ' + e.message); }
    });
    return chain;
  }
  function readCopied() { try { return JSON.parse((st && st.getItem(COPIED)) || '{}') || {}; } catch (e) { return {}; } }
  let copied = readCopied();
  function saveCopied() { try { if (st) st.setItem(COPIED, JSON.stringify(copied)); } catch (e) { /* storage full: copy again next time */ } }
  const forget = id => { if (copied[id]) { delete copied[id]; saveCopied(); } };

  const msgIn = m => ({ id: m.id, seq: m.seq || 0, role: m.role, content: m.content || '', model: m.model || null, meta: m.meta || null });
  // Reads: the server, or the copy when the server can't be reached.
  const orCopy = (name, fn) => async (...args) => {
    try { return await serverApi[name](...args); } catch (e) {
      if (!e || !e.offline) throw e;
      return local(() => fn(...args));
    }
  };

  const api = Object.create(serverApi);
  Object.assign(api, {
    async upsertChat(body) {
      const r = await serverApi.upsertChat(body);
      forget(body.id);
      copy(() => db.upsertChat({ id: body.id, title: body.title, mode: body.mode, project_id: r.project_id || null }));
      return r;
    },
    async deleteChat(id) {
      const r = await serverApi.deleteChat(id);
      forget(id);
      copy(() => db.deleteChat(id).catch(e => { if (!e || e.code !== 'not_found') throw e; }));
      return r;
    },
    async saveMessage(chatId, m) {
      const r = await serverApi.saveMessage(chatId, m);
      forget(chatId);
      copy(() => db.saveMessage(chatId, msgIn(m)));
      return r;
    },
    async saveVersion(projectId, body) {
      const r = await serverApi.saveVersion(projectId, body);
      // Run and message links point at rows only the server has, so the copy leaves them out.
      copy(() => db.saveVersion(projectId, { files: body.files || {}, deleted: body.deleted || [], replace: !!body.replace }));
      return r;
    },
    listChats: orCopy('listChats', () => db.listChats()),
    listMessages: orCopy('listMessages', id => db.listMessages(id)),
    getFiles: orCopy('getFiles', pid => db.getFiles(pid)),
    listVersions: orCopy('listVersions', pid => db.listVersions(pid)),
    listRuns: orCopy('listRuns', id => db.listRuns(id)),

    keepCopy: {
      /** After loading a chat from the server: write it to the copy if it changed since last time. */
      chat(c, msgs, filesOut) {
        const files = (filesOut && filesOut.files) || {};
        const h = hash(JSON.stringify([c.title, c.mode, c.project_id, msgs.map(msgIn), files]));
        if (copied[c.id] === h) return chain;
        return copy(async () => {
          await db.upsertChat({ id: c.id, title: c.title, mode: c.mode, project_id: c.project_id || null });
          const have = new Map((await db.listMessages(c.id)).map(m => [m.id, m]));
          for (const m of msgs) {
            const x = msgIn(m), old = have.get(m.id);
            if (!old || JSON.stringify(msgIn(old)) !== JSON.stringify(x)) await db.saveMessage(c.id, x);
          }
          // The whole project; the local database keeps no new version when nothing changed.
          if (c.project_id && Object.keys(files).length) await db.saveVersion(c.project_id, { files: files, replace: true });
          copied[c.id] = h; saveCopied();
        });
      },
      /** After loading the server's list: chats deleted elsewhere leave the copy too. */
      prune(ids) {
        const keep = new Set(ids);
        return copy(async () => {
          for (const c of await db.listChats()) if (!keep.has(c.id)) { await db.deleteChat(c.id); delete copied[c.id]; }
          saveCopied();
        });
      },
      /** For starting offline: the copy, read like the server. */
      local: {
        listChats: () => local(() => db.listChats()),
        listMessages: id => local(() => db.listMessages(id)),
        getFiles: pid => local(() => db.getFiles(pid))
      },
      /** Resolves when every copy asked for so far is written (tests). */
      idle: () => chain
    }
  });
  return api;
}
