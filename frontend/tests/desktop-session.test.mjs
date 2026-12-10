// The sign-in token store for Forge for Windows (src/desktop-session.js), with a fake Tauri bridge
// and a fake localStorage. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';

const vault = new Map();
const calls = [];
let failGet = false, failSet = false;
const ls = new Map();
globalThis.localStorage = {
  getItem: k => (ls.has(k) ? ls.get(k) : null),
  setItem: (k, v) => { ls.set(k, String(v)); },
  removeItem: k => { ls.delete(k); }
};
globalThis.window = {
  __TAURI__: {
    core: {
      invoke: async (cmd, args) => {
        calls.push(cmd);
        await new Promise(r => setTimeout(r, Math.random() * 5));   // writes finish in any order unless chained
        if (cmd === 'secret_get') { if (failGet) throw { code: 'keychain', message: 'locked' }; return vault.has(args.name) ? vault.get(args.name) : null; }
        if (cmd === 'secret_set') { if (failSet) throw { code: 'keychain', message: 'locked' }; vault.set(args.name, args.value); return { name: args.name, last4: args.value.slice(-4) }; }
        if (cmd === 'secret_delete') return vault.delete(args.name);
        throw new Error('unexpected ' + cmd);
      }
    }
  }
};
const { desktopTokenStore } = await import('../src/desktop-session.js');
const reset = () => { vault.clear(); ls.clear(); calls.length = 0; failGet = failSet = false; };

test('moves a token from localStorage into Credential Manager', async () => {
  reset();
  ls.set('forge.refresh', 'old-token');
  const ts = await desktopTokenStore();
  assert.equal(ts.get(), 'old-token');
  assert.equal(vault.get('session:refresh'), 'old-token');
  assert.equal(ls.has('forge.refresh'), false);
});

test('a token already in Credential Manager wins over a leftover localStorage copy', async () => {
  reset();
  vault.set('session:refresh', 'vault-token');
  ls.set('forge.refresh', 'stale-token');
  const ts = await desktopTokenStore();
  assert.equal(ts.get(), 'vault-token');
  assert.equal(vault.get('session:refresh'), 'vault-token');
  assert.equal(ls.has('forge.refresh'), false);
});

test('keeps rotating tokens in order and deletes on sign-out', async () => {
  reset();
  const ts = await desktopTokenStore();
  assert.equal(ts.get(), null);
  for (let i = 1; i <= 8; i++) ts.set('token-' + i);
  assert.equal(ts.get(), 'token-8');           // api.js reads synchronously
  await ts.flush();
  assert.equal(vault.get('session:refresh'), 'token-8');
  ts.del();
  assert.equal(ts.get(), null);
  await ts.flush();
  assert.equal(vault.has('session:refresh'), false);
  assert.equal(ls.size, 0);                   // nothing went to localStorage
});

test('falls back to localStorage when Credential Manager cannot be read', async () => {
  reset();
  failGet = true;
  ls.set('forge.refresh', 'old-token');
  assert.equal(await desktopTokenStore(), null);
  assert.equal(ls.get('forge.refresh'), 'old-token');   // left where it was
});

test('keeps the localStorage copy when moving it fails', async () => {
  reset();
  failSet = true;
  ls.set('forge.refresh', 'old-token');
  assert.equal(await desktopTokenStore(), null);
  assert.equal(ls.get('forge.refresh'), 'old-token');
});

test('a failed write does not stop later writes', async () => {
  reset();
  const ts = await desktopTokenStore();
  const warn = console.warn; console.warn = () => {};
  failSet = true; ts.set('token-1'); await ts.flush();
  failSet = false; ts.set('token-2'); await ts.flush();
  console.warn = warn;
  assert.equal(vault.get('session:refresh'), 'token-2');
});
