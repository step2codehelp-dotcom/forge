// Reads a file the person adds to Paper mode, in the browser: nothing is uploaded to read it. PDFs with
// Mozilla's pdf.js (loaded only when a PDF is added), Word files (.docx) with JSZip, and text files (.bib,
// .tex, .txt, .md) as they are. Headings are kept as "# " lines, so "Check my paper" can find the sections.

export const MAX_FILE = 25 * 1024 * 1024;   // 25 MB
export const MAX_TEXT = 300000;              // characters kept from one file
const MAX_PAGES = 80;

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = s => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()]);

/** A Word file's text from word/document.xml: one line per paragraph, headings as "# " (Heading 1) to "### ". */
export function docxText(xml) {
  const out = [];
  for (const m of String(xml || '').matchAll(/<w:p[ >][\s\S]*?<\/w:p>|<w:p\/>/g)) {
    const p = m[0];
    const style = (/<w:pStyle w:val="([^"]+)"/.exec(p) || [])[1] || '';
    const text = unxml(p.replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<[^>]+>/g, (t, x) => x || '')).replace(/[ \t]+/g, ' ').trim();
    if (!text) { out.push(''); continue; }
    const h = /^(?:heading|berschrift|titre)\s*([1-6])$/i.exec(style.replace(/[^a-z0-9]/gi, ' ').trim()) || (/^title$/i.test(style) ? [0, '1'] : null);
    out.push(h ? '#'.repeat(Math.min(3, +h[1])) + ' ' + text : text);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * A PDF page's text items ({str, h, y, eol}) as lines, with the lines in a larger font than the body marked
 * as headings ("# "). `body` is the body text's font size, found over the whole file.
 */
export function pdfLines(items, body) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (cur && Math.abs(it.y - cur.y) > Math.max(2, cur.h * 0.5)) { lines.push(cur); cur = null; }
    if (!cur) cur = { text: '', h: 0, y: it.y };
    cur.text += it.str; cur.h = Math.max(cur.h, it.h);
    if (it.eol) { lines.push(cur); cur = null; }
  }
  if (cur) lines.push(cur);
  return lines.map(l => {
    const t = l.text.replace(/\s+/g, ' ').trim();
    if (!t) return '';
    const words = t.split(' ').length;
    return body && l.h > body * 1.12 && words <= 14 && !/[.,;:]$/.test(t) ? '# ' + t : t;
  }).filter((t, i, a) => t || (a[i - 1] && a[i - 1] !== '')).join('\n');
}
/** The font size most of the text is set in (by characters). */
export function bodySize(pages) {
  const count = {};
  pages.forEach(items => items.forEach(it => { const k = Math.round(it.h * 2) / 2; count[k] = (count[k] || 0) + it.str.length; }));
  return +Object.keys(count).sort((a, b) => count[b] - count[a])[0] || 0;
}

let pdfjs = null;
async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  pdfjs = lib;
  return lib;
}
async function readPdf(buf) {
  const lib = await loadPdfjs();
  const task = lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true });
  const doc = await task.promise;
  try {
    const n = Math.min(doc.numPages, MAX_PAGES), pages = [];
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      pages.push(tc.items.filter(it => 'str' in it).map(it => ({ str: it.str, h: Math.abs(it.height || it.transform[3] || 0), y: it.transform[5], eol: !!it.hasEOL })));
      if (page.cleanup) page.cleanup();
    }
    const body = bodySize(pages);
    const meta = await doc.getMetadata().catch(() => null);
    const metaTitle = String((meta && meta.info && meta.info.Title) || '').trim();
    // The title: the largest text near the top of the first page, unless the file's own title looks real.
    const first = (pages[0] || []).filter(it => it.str.trim());
    const top = first.length ? Math.max(...first.slice(0, 40).map(it => it.h)) : 0;
    const big = first.filter(it => it.h >= top - 0.5).map(it => it.str).join(' ').replace(/\s+/g, ' ').trim();
    const useMeta = metaTitle.length > 8 && !/^(microsoft word|untitled|document\d*|slide \d|pdf|\S+\.(docx?|pdf|tex))/i.test(metaTitle);
    return { text: pages.map(items => pdfLines(items, body)).join('\n\n'), pages: doc.numPages, title: useMeta ? metaTitle : big.slice(0, 300), cut: doc.numPages > n };
  } finally { task.destroy(); }
}
async function readDocx(buf) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buf);
  const f = zip.file('word/document.xml');
  if (!f) throw new Error('This Word file has no text that Forge can read.');
  const text = docxText(await f.async('string'));
  const title = (/^# (.+)$/m.exec(text) || [])[1] || text.split('\n').find(l => l.trim()) || '';
  return { text: text, title: title.slice(0, 300) };
}

/** The kind of file from its name: pdf, docx, bib, text, or '' when Forge can't read it. */
export function kindOf(name) {
  const ext = (/\.([a-z0-9]+)$/i.exec(String(name || '')) || [])[1] || '';
  const e = ext.toLowerCase();
  if (e === 'pdf') return 'pdf';
  if (e === 'docx') return 'docx';
  if (e === 'bib' || e === 'bibtex') return 'bib';
  if (['txt', 'md', 'tex', 'markdown', 'csv', 'ris'].includes(e)) return 'text';
  return '';
}
/** {name, kind, text, title, pages?, cut} from a File. Throws an Error with a plain message when it can't be read. */
export async function readFile(file) {
  const kind = kindOf(file.name);
  if (!kind) throw new Error(file.name + ': Forge reads PDF, Word (.docx), .bib, .tex, .txt and .md files.' + (/\.doc$/i.test(file.name) ? ' Save the .doc file as .docx first.' : ''));
  if (file.size > MAX_FILE) throw new Error(file.name + ' is larger than 25 MB.');
  let r;
  try {
    if (kind === 'pdf') r = await readPdf(await file.arrayBuffer());
    else if (kind === 'docx') r = await readDocx(await file.arrayBuffer());
    else r = { text: await file.text(), title: '' };
  } catch (e) {
    if (e && /password/i.test(e.name + ' ' + e.message)) throw new Error(file.name + ' is protected with a password. Save a copy without the password and add that.');
    throw new Error(file.name + ': ' + ((e && e.message) || 'Forge couldn\'t read this file.'));
  }
  const text = String(r.text || '').replace(/\u0000/g, '').trim();
  if (kind === 'pdf' && text.replace(/\s/g, '').length < 200) throw new Error(file.name + ' has almost no text Forge can read. It may be scanned pages (pictures of text), which Forge can\'t read yet.');
  return { name: file.name, kind: kind, text: text.slice(0, MAX_TEXT), title: r.title || '', pages: r.pages, cut: !!r.cut || text.length > MAX_TEXT };
}
