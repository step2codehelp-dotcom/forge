// The login's refresh token in Forge for Windows lives in Windows Credential Manager (plan task 38),
// not in localStorage. api.js reads the token synchronously, so this store keeps it in memory and
// writes every change to Credential Manager in order. In a browser it returns null and api.js keeps
// using localStorage.
import desktop from './desktop.js';

/**
 * opts (tests only): { name: 'session:…', legacyKey: 'forge.refresh' }
 * Returns { get(), set(v), del(), flush() } or null outside the desktop app or when Credential
 * Manager can't be used (then the token stays in localStorage, as before).
 */
export async function desktopTokenStore(opts) {
  if (!desktop.isDesktop) return null;
  const o = opts || {};
  const name = o.name || 'session:refresh', legacyKey = o.legacyKey || 'forge.refresh';
  let value;
  try { value = await desktop.secrets.get(name); } catch (e) { return null; }
  // A token saved by an older version: move it, and remove the copy only once it is stored.
  let old = null;
  try { old = localStorage.getItem(legacyKey); } catch (e) { old = null; }
  if (old) {
    try {
      if (!value) { await desktop.secrets.set(name, old); value = old; }
      localStorage.removeItem(legacyKey);
    } catch (e) { if (!value) return null; }
  }
  let chain = Promise.resolve();
  const write = fn => { chain = chain.then(fn).catch(e => { if (typeof console !== 'undefined') console.warn('Couldn\'t save the sign-in to Windows Credential Manager: ' + e.message); }); return chain; };
  return {
    get: () => value || null,
    set: v => { value = v || null; write(() => (v ? desktop.secrets.set(name, v) : desktop.secrets.delete(name))); },
    del: () => { value = null; write(() => desktop.secrets.delete(name)); },
    flush: () => chain
  };
}
