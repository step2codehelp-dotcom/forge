// Screenshots of the preview that the person can comment on: kept in this browser (IndexedDB, like the
// papers' PDFs) and keyed by the message they belong to, plus the helpers that turn a click on a screenshot
// into words the model can act on ("the button "Add task" near the top").

const DB_NAME = 'forge-shots';
const STORE = 'shots';
const KEEP = 40;

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const idb = globalThis.indexedDB;
    if (!idb) { reject(new Error('This browser keeps no screenshots.')); return; }
    const req = idb.open(DB_NAME, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'key' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The screenshot store is busy in another tab.'));
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}
function done(req) {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}

/** The screenshot kept for this message ({ key, url, width, height, map, at }), or null. Never throws. */
export async function getShot(key) {
  try {
    const db = await openDb();
    const row = await done(db.transaction(STORE, 'readonly').objectStore(STORE).get(key));
    return row && row.url ? row : null;
  } catch (e) { return null; }
}

/** Keep a screenshot; the oldest go past 40. Never throws. */
export async function putShot(key, shot) {
  try {
    const db = await openDb();
    await done(db.transaction(STORE, 'readwrite').objectStore(STORE).put({ key: key, url: shot.url, width: shot.width, height: shot.height, map: shot.map || [], at: Date.now() }));
    const all = await done(db.transaction(STORE, 'readonly').objectStore(STORE).getAll());
    if (all.length > KEEP) {
      const old = all.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(KEEP);
      const del = db.transaction(STORE, 'readwrite').objectStore(STORE);
      await Promise.all(old.map(r => done(del.delete(r.key))));
    }
    return true;
  } catch (e) { return false; }
}

/** Forget every kept screenshot (signing out). Never throws. */
export async function clearShots() {
  try {
    const db = await openDb();
    await done(db.transaction(STORE, 'readwrite').objectStore(STORE).clear());
  } catch (e) { /* nothing kept */ }
}

// The page's elements, as the preview reported them: [x, y, width, height, name, text] in page pixels.
const WEAK = /^(div|span|section|main|article|body|html|ul|ol|form|header|footer|nav|aside)\b/;
/** The element under a point: the smallest box that holds it, preferring named controls and text. */
export function elementAt(map, x, y) {
  let best = null, bestScore = Infinity;
  (map || []).forEach(e => {
    if (!Array.isArray(e) || x < e[0] || y < e[1] || x > e[0] + e[2] || y > e[1] + e[3]) return;
    // Area decides; a plain wrapper counts as larger, so a button or heading inside it wins.
    const score = e[2] * e[3] * (WEAK.test(e[4]) && !/[#.]/.test(e[4]) ? 4 : 1);
    if (score < bestScore) { best = e; bestScore = score; }
  });
  return best;
}

/** Where a point is on the page, in words: "near the top left". */
export function placeOf(x, y, width, height) {
  const v = y < height / 3 ? 'top' : y < 2 * height / 3 ? 'middle' : 'bottom';
  const h = x < width / 3 ? 'left' : x < 2 * width / 3 ? 'centre' : 'right';
  return v === 'middle' && h === 'centre' ? 'in the middle' : 'near the ' + v + (h === 'centre' ? '' : ' ' + h);
}

const isWeak = e => WEAK.test(e[4]) && !String(e[5] || '').trim();
const named = e => e[4] + (String(e[5] || '').trim() ? ' "' + String(e[5]).trim() + '"' : '');
/** The closest element with words of its own, within `max` pixels: for a click on empty space. */
export function nearestText(map, x, y, max) {
  let best = null, bd = max;
  (map || []).forEach(e => {
    if (!Array.isArray(e) || !String(e[5] || '').trim()) return;
    const d = Math.hypot(Math.max(e[0] - x, 0, x - e[0] - e[2]), Math.max(e[1] - y, 0, y - e[1] - e[3]));
    if (d < bd) { bd = d; best = e; }
  });
  return best;
}

/** A pin in words: the element and where it is. */
export function describePin(pin, shot) {
  const el = elementAt(shot.map, pin.x, pin.y);
  const where = placeOf(pin.x, pin.y, shot.width || 1, shot.height || 1) + ' of the page';
  if (!el || isWeak(el)) {
    const near = nearestText(shot.map, pin.x, pin.y, 64);
    if (near) return 'Next to ' + named(near) + (el ? ' (inside ' + el[4] + ')' : '') + ', ' + where;
    if (!el) return where.charAt(0).toUpperCase() + where.slice(1) + ' (' + Math.round(pin.x) + ', ' + Math.round(pin.y) + ' px)';
  }
  return 'On ' + named(el) + ', ' + where;
}

/** The change request for comments pinned on a screenshot. */
export function pinsPrompt(pins, shot) {
  const list = (pins || []).filter(p => String(p.text || '').trim());
  if (!list.length) return '';
  return 'Changes from my comments on a screenshot of the preview:\n' +
    list.map((p, i) => (i + 1) + '. ' + describePin(p, shot) + ': ' + String(p.text).replace(/\s+/g, ' ').trim()).join('\n');
}
