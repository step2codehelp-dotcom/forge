// Papers' PDFs, kept in this browser (IndexedDB) so a reload shows the PDF at once instead of compiling it again
// (about 20 seconds on the PDF maker, longer when it has to wake up). Keyed by the LaTeX the PDF was made from,
// so a changed paper never shows an old PDF. Only the last few are kept: PDFs are large.

const DB_NAME = 'forge-pdfs';
const STORE = 'pdfs';
const KEEP = 12;

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const idb = globalThis.indexedDB;
    if (!idb) { reject(new Error('This browser keeps no PDFs.')); return; }
    const req = idb.open(DB_NAME, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'key' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The PDF store is busy in another tab.'));
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}
function done(req) {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}

/** The PDF made from this LaTeX ({ key, blob, pages, seconds, exact, problems, at }), or null. Never throws. */
export async function getPdf(key) {
  try {
    const db = await openDb();
    const row = await done(db.transaction(STORE, 'readonly').objectStore(STORE).get(key));
    return row && row.blob ? row : null;
  } catch (e) { return null; }
}

/** Keep a PDF; the oldest go when there are more than a dozen. Never throws. */
export async function putPdf(entry) {
  try {
    const db = await openDb();
    const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
    await done(store.put(Object.assign({ at: Date.now() }, entry)));
    const all = await done(db.transaction(STORE, 'readonly').objectStore(STORE).getAll());
    if (all.length > KEEP) {
      const old = all.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(KEEP);
      const del = db.transaction(STORE, 'readwrite').objectStore(STORE);
      await Promise.all(old.map(r => done(del.delete(r.key))));
    }
    return true;
  } catch (e) { return false; }
}

/** Forget every kept PDF (signing out). Never throws. */
export async function clearPdfs() {
  try {
    const db = await openDb();
    await done(db.transaction(STORE, 'readwrite').objectStore(STORE).clear());
  } catch (e) { /* nothing kept */ }
}
