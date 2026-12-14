// Downloads: project ZIP (JSZip), slides (.pptx, PptxGenJS), documents (.docx, docx) and
// sheets (.xlsx, ExcelJS). Each library loads only when its button is pressed.

import { THEME as T, plain, labelOf, layoutAt, isDark, kickerOf, figuresOf, density, twoCols, cardBox, figBox, headBox, keyFigure, whenOf, closingLines } from './deck.js';

const EMBER = T.ember, INK = T.ink, MUTED = T.muted, LINE = T.line;

function save(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export function safeName(s, fallback) {
  const n = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/, '');
  return n || fallback || 'forge-project';
}

// ---------------------------------------------------------------- ZIP
// `exec`: paths stored as runnable on Mac and Linux (start.sh).
export async function downloadZip(files, name, exec) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const dir = zip.folder(name), run = exec || [];
  Object.keys(files).sort().forEach(p => { if (!p.startsWith('.forge/')) dir.file(p, files[p], run.includes(p) ? { unixPermissions: 0o755 } : undefined); });
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 }, platform: run.length ? 'UNIX' : 'DOS' });
  save(blob, name + '.zip');
  return blob.size;
}

// ---------------------------------------------------------------- PowerPoint
// The same layouts and sizes as the Slides tab (engine/deck.js and SLIDE_CSS in app.js): positions
// there are in slide widths (cqw), and 1cqw is 0.1333 in on the 13.33 x 7.5 in slide.
const IN = v => Math.round(v * 13.3333) / 100;
const PT = cq => Math.round(cq / 0.10417 * 2) / 2;

export async function exportPptx(slides, title) {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';   // 13.33 x 7.5 in
  pptx.title = plain(title) || 'Presentation';
  pptx.company = 'Made with Forge';
  pptx.theme = { headFontFace: T.serif, bodyFontFace: T.sans };
  const n = slides.length, SH = pptx.ShapeType;
  slides.forEach((s, i) => {
    const sl = pptx.addSlide();
    const lay = layoutAt(s, i, n), dark = isDark(s, i, n), k = kickerOf(s, i);
    const C = dark ? { bg: T.night, ink: 'FFFFFF', text: 'D9D1C8', muted: T.nightMuted, rule: '3A322D', card: '231D1A', kick: T.amber }
      : { bg: 'FFFFFF', ink: T.ink, text: T.ink2, muted: T.muted, rule: T.line, card: T.tint, kick: T.ember };
    sl.background = { color: C.bg };
    const box = (x, y, w, h, color, tr) => sl.addShape(SH.rect, { x: IN(x), y: IN(y), w: IN(w), h: IN(h), fill: { color: color, transparency: tr || 0 }, line: { type: 'none' } });
    const circle = (x, y, d, color, tr) => sl.addShape(SH.ellipse, { x: IN(x), y: IN(y), w: IN(d), h: IN(d), fill: { color: color, transparency: tr || 0 }, line: { type: 'none' } });
    const text = (t, x, y, w, h, o) => sl.addText(t, Object.assign({ x: IN(x), y: IN(y), w: IN(w), h: IN(h), margin: 0, valign: 'top', fontFace: T.sans, color: C.text }, o));
    // background shapes
    if (dark) { circle(60, -16.5, 54, T.ember, 80); circle(79.5, 25.5, 33, T.amber, 84); }
    else circle(85.5, -11.25, 25.5, T.blush);
    // footer
    sl.addShape(SH.line, { x: IN(5.625), y: IN(51.4), w: IN(88.75), h: 0, line: { color: C.rule, width: 0.75 } });
    text(plain(s.footer || 'Made with Forge'), 5.625, 52.3, 70, 1.6, { fontSize: 9, color: C.muted });
    text((i + 1) + ' / ' + n, 80, 52.3, 14.375, 1.6, { fontSize: 9, color: C.muted, align: 'right' });

    if (lay === 'title' || lay === 'closing') {
      box(5.625, 18.4, 4.5, 0.45, T.ember);
      if (k) text(k.toUpperCase(), 5.625, 19.9, 60, 1.6, { fontSize: 12, bold: true, color: T.amber, charSpacing: 2 });
      const lines = Math.max(1, Math.min(3, Math.ceil(plain(s.title).length / 26)));
      text(plain(s.title), 5.625, 22.5, 64.5, lines * 5.2 + 1, { fontSize: 46, fontFace: T.serif, color: 'FFFFFF', lineSpacingMultiple: 0.95 });
      const sub = lay === 'closing' ? closingLines(s).join('\n') : plain(s.sub || '');
      if (sub) text(sub, 5.625, 22.5 + lines * 5.2 + 1.6, 60, 14, { fontSize: 18, color: T.nightMuted, lineSpacingMultiple: 1.1 });
      return;
    }
    if (k) { box(5.625, 4.89, 3, 0.3, C.kick); text(k.toUpperCase(), 9.625, 4.35, 70, 1.4, { fontSize: 11, bold: true, color: C.kick, charSpacing: 2, valign: 'middle' }); }
    const hb = headBox(s), X = 5.625, Y = hb.bodyTop, W = 88.75, room = 48.75 - Y;
    text(plain(s.title), 5.625, 6.6, 84.375, hb.titleLines * 3.75 + 0.8, { fontSize: 32, fontFace: T.serif, color: C.ink });
    if (hb.lead) text(hb.lead, X, hb.leadTop, 80, hb.leadLines * 2.25 + 0.5, { fontSize: 15, color: C.muted });
    // A list of points: each starts with a square bullet in ember (PowerPoint colours a bullet like the
    // paragraph's first run, so it starts with an empty ember run), then a bold label and the text.
    const points = (list, fs, gap) => [].concat(...list.map(b => {
      const lb = labelOf(b);
      return [{ text: '\u200B', options: { color: T.ember, bullet: { code: '25A0', indent: Math.round(fs * 1.1) }, paraSpaceAfter: Math.round(fs * (gap || 0.62)) } }]
        .concat(lb.label ? [{ text: lb.label + ': ', options: { bold: true, color: C.ink } }] : [])
        .concat([{ text: lb.text, options: { color: C.text, breakLine: true } }]);
    }));
    if (lay === 'chart') {
      const bh = Math.max(12, room - 10);
      sl.addChart(pptx.ChartType.bar, [{ name: plain(s.title), labels: s.bars.map(b => plain(b[0])), values: s.bars.map(b => Number(b[1]) || 0) }], {
        x: IN(X), y: IN(Y + 0.5), w: IN(W), h: IN(bh + 6.5), barDir: 'col', barGapWidthPct: 55, chartColors: [T.ember], showValue: true, showLegend: false,
        dataLabelColor: C.ink, dataLabelFontSize: 12, dataLabelFontBold: true, dataLabelPosition: 'outEnd', dataLabelFontFace: T.sans,
        dataLabelFormatCode: s.bars.some(b => !Number.isInteger(Number(b[1]))) ? '#,##0.0' : '#,##0', catAxisLabelFontFace: T.sans,
        valAxisHidden: true, valGridLine: { style: 'none' }, catGridLine: { style: 'none' },
        catAxisLabelColor: C.muted, catAxisLabelFontSize: 12, catAxisLineShow: true, catAxisLineColor: C.rule
      });
      if (s.note) text(plain(s.note), X, Y + bh + 7.2, W, 2, { fontSize: 12, color: C.muted });
    } else if (lay === 'agenda') {
      const b = s.bullets, two = b.length > 3, rows = two ? Math.ceil(b.length / 2) : b.length, rh = Math.min(11, room / rows), cw = two ? (W - 4.5) / 2 : W;
      b.forEach((x, j) => {
        const L = X + (two ? Math.floor(j / rows) : 0) * (cw + 4.5), top = Y + (two ? j % rows : j) * rh;
        sl.addShape(SH.line, { x: IN(L), y: IN(top), w: IN(cw), h: 0, line: { color: C.rule, width: 0.75 } });
        text(String(j + 1).padStart(2, '0'), L, top + 1.3, 5, 2.6, { fontSize: 22, fontFace: T.serif, color: T.ember });
        text(plain(x), L + 5.5, top + 1.3, cw - 5.5, rh - 1.5, { fontSize: 18, color: C.ink, lineSpacingMultiple: 1.0, fit: 'shrink' });
      });
    } else if (lay === 'timeline') {
      const pts = s.bullets.map(whenOf), cw = W / pts.length, ch = Math.max(6, Math.min(12, room - 14));
      box(X, Y + 8.9, W, 0.22, C.rule);
      pts.forEach((pt, j) => {
        const L = X + j * cw, mid = L + cw / 2;
        text(pt.when, L + 0.75, Y + 3, cw - 1.5, 4.4, { fontSize: 20, fontFace: T.serif, color: C.ink, align: 'center' });
        circle(mid - 1.3, Y + 7.7, 2.6, C.bg); circle(mid - 0.8, Y + 8.2, 1.6, T.ember);
        box(L + 0.75, Y + 12.6, cw - 1.5, ch, C.card); box(L + 0.75, Y + 12.6, cw - 1.5, 0.3, T.ember);
        text(pt.text, L + 2.25, Y + 12.9, cw - 4.5, ch - 0.3, { fontSize: 15, color: C.text, align: 'center', valign: 'middle', lineSpacingMultiple: 1.05, fit: 'shrink' });
      });
    } else if (lay === 'split') {
      const kf = keyFigure(s), n2 = s.bullets.reduce((a, b) => a + plain(b).length, 0), fs = n2 > 480 ? 14 : n2 > 340 ? 15 : 17;
      text(points(s.bullets, fs), X, Y, 51, room, { fontSize: fs, lineSpacingMultiple: 1.05, fit: 'shrink' });
      const PX = X + 55.5, PW = W - 55.5, PH = room - 1;
      box(PX, Y, PW, PH, T.night); box(PX, Y, PW, 0.375, T.ember);
      text(kf.label.toUpperCase(), PX + 3, Y + 3, PW - 6, 1.5, { fontSize: 10, bold: true, color: T.amber, charSpacing: 2 });
      text(kf.big, PX + 3, Y + 6.45, PW - 6, 6, { fontSize: 54, fontFace: T.serif, color: T.ember });
      text(kf.text, PX + 3, Y + 14.05, PW - 6, PH - 16, { fontSize: 16, color: 'D9D1C8', lineSpacingMultiple: 1.05, fit: 'shrink' });
    } else if (lay === 'figures') {
      const f = figuresOf(s), m = f.length, fb = figBox(f, room), w = fb.w;
      f.forEach((x, j) => {
        const L = X + j * (w + 2.25);
        box(L, Y + 1.5, w, fb.h, C.card); box(L, Y + 1.5, 0.3, fb.h, T.ember);
        text(x[0], L + 2.55, Y + 3.9, w - 4.8, 5.4, { fontSize: m === 4 ? 36 : 44, fontFace: T.serif, color: T.ember });
        text(x[1], L + 2.55, Y + 10.9, w - 4.8, fb.h - 12, { fontSize: 15, color: C.text, valign: 'bottom', lineSpacingMultiple: 1.05, fit: 'shrink' });
      });
      if (s.note) text(plain(s.note), X, Y + fb.h + 3.5, W, 2, { fontSize: 12, color: C.muted });
    } else if (lay === 'cards') {
      const b = s.bullets, cb = cardBox(s, room), q = cb.q, cols = cb.cols, w = cb.w, h = cb.h;
      b.forEach((x, j) => {
        const L = X + (j % cols) * (w + 2.25), top = Y + Math.floor(j / cols) * (h + 2.25), lb = labelOf(x);
        box(L, top, w, h, C.card); box(L, top, w, 0.375, T.ember);
        const runs = (lb.label ? [{ text: lb.label, options: { bold: true, color: C.ink, fontSize: 16, breakLine: true, paraSpaceAfter: 4 } }] : [])
          .concat([{ text: lb.text, options: { color: C.text, fontSize: q ? 14 : 15 } }]);
        if (q) {
          text(String(j + 1).padStart(2, '0'), L + 2.25, top + 2.3, 5, 3, { fontSize: 24, fontFace: T.serif, color: T.ember });
          text(runs, L + 7.45, top + 2.3, w - 9.7, h - 4, { lineSpacingMultiple: 1.05, fit: 'shrink' });
        } else {
          text(String(j + 1).padStart(2, '0'), L + 2.25, top + 2.6, 8, 3, { fontSize: 26, fontFace: T.serif, color: T.ember });
          text(runs, L + 2.25, top + 7.7, w - 4.5, h - 9.95, { valign: 'bottom', lineSpacingMultiple: 1.05, fit: 'shrink' });
        }
      });
    } else {
      const dn = density(s), fs = dn < 0 ? 22 : [20, 18, 16][dn];
      let top = Y;
      const paras = s.paras || [];
      if (paras.length) {
        const h = paras.reduce((a, p) => a + Math.ceil(plain(p).length / 95) * 2.6, 0) + 1.2;
        text(paras.map(p => ({ text: plain(p), options: { breakLine: true, paraSpaceAfter: 8 } })), X, top, 80, h, { fontSize: 17, color: C.muted });
        top += h;
      }
      const b = s.bullets || [];
      const groups = twoCols(s) ? [b.slice(0, Math.ceil(b.length / 2)), b.slice(Math.ceil(b.length / 2))] : [b];
      const gw = groups.length === 2 ? (W - 4.5) / 2 : W;
      groups.forEach((g, gi) => { if (g.length) text(points(g, fs, dn < 0 ? 0.85 : 0.62), X + gi * (gw + 4.5), top, gw, 48.75 - top, { fontSize: fs, lineSpacingMultiple: 1.05, fit: 'shrink' }); });
    }
  });
  save(await oneParaProps(await pptx.write({ outputType: 'blob' })), safeName(title, 'slides') + '.pptx');
}
// PptxGenJS writes paragraph settings (<a:pPr>) before every run of a line, but a paragraph may
// have only one, at its start: keep the first and drop the rest, or PowerPoint may need to repair the file.
const PPR = /<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/g;
export function fixParaXml(xml) {
  return xml.replace(/<a:p>([\s\S]*?)<\/a:p>/g, (all, inner) => {
    let first = true;
    return '<a:p>' + inner.replace(PPR, m => (first ? ((first = false), m) : '')) + '</a:p>';
  });
}
async function oneParaProps(blob) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(blob);
  const names = Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  for (const n of names) zip.file(n, fixParaXml(await zip.file(n).async('string')));
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', compression: 'DEFLATE' });
}

// ---------------------------------------------------------------- Word
function inlineRuns(d, text, base) {
  const runs = [];
  const re = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0, m;
  const push = (t, o) => { if (t) runs.push(new d.TextRun(Object.assign({ text: t }, base || {}, o || {}))); };
  while ((m = re.exec(text))) {
    push(text.slice(last, m.index));
    const tok = m[0];
    if (/^(\*\*|__)/.test(tok)) push(tok.slice(2, -2), { bold: true });
    else if (/^`/.test(tok)) push(tok.slice(1, -1), { font: 'Consolas' });
    else if (/^\[/.test(tok)) {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
      runs.push(new d.ExternalHyperlink({ link: lm[2], children: [new d.TextRun({ text: lm[1], style: 'Hyperlink' })] }));
    } else push(tok.slice(1, -1), { italics: true });
    last = m.index + tok.length;
  }
  push(text.slice(last));
  return runs.length ? runs : [new d.TextRun('')];
}

// Today's date for the line above a document's title, e.g. "11 December 2026".
export const longDate = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

// A picture data URL as PNG bytes and its size, for Word (SVG is drawn on a canvas first).
async function pictureBytes(src, width) {
  const img = new Image();
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error('A figure could not be drawn')); img.src = src; });
  const w = width || img.naturalWidth || 640, h = Math.round(w * (img.naturalHeight || 360) / (img.naturalWidth || 640));
  const c = document.createElement('canvas');
  c.width = w * 2; c.height = h * 2;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
  return { data: new Uint8Array(await blob.arrayBuffer()), width: w, height: h };
}
const FIG_LINE = /^\s*!\[([^\]]*)\]\((data:image\/(?:svg\+xml|png|jpeg|webp);base64,[A-Za-z0-9+/=]+)\)\s*$/;

export async function exportDocx(markdown, title) {
  const d = await import('docx');
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const border = (color, size, space) => Object.assign({ style: d.BorderStyle.SINGLE, size: size || 4, color: color }, space ? { space: space } : {});
  const cellBorder = border(T.line, 4);
  let titled = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], t = line.trim();
    if (!t) continue;
    const fig = FIG_LINE.exec(t);
    if (fig) {
      const pic = await pictureBytes(fig[2], 600);
      out.push(new d.Paragraph({ alignment: d.AlignmentType.CENTER, keepNext: true, spacing: { before: 200, after: 80 },
        children: [new d.ImageRun({ type: 'png', data: pic.data, transformation: { width: pic.width, height: pic.height } })] }));
      out.push(new d.Paragraph({ spacing: { after: 240 }, children: inlineRuns(d, fig[1], { size: 19, color: T.muted }) }));
      continue;
    }
    if (/^```/.test(t)) {
      const code = [];
      for (i++; i < lines.length && !/^```/.test(lines[i].trim()); i++) code.push(lines[i]);
      code.forEach((c, ci) => out.push(new d.Paragraph({ children: [new d.TextRun({ text: c || ' ', font: 'Consolas', size: 19, color: T.ink })],
        shading: { type: d.ShadingType.CLEAR, fill: T.tint, color: 'auto' }, spacing: { after: ci === code.length - 1 ? 200 : 0, line: 260 }, indent: { left: 200, right: 200 } })));
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(t);
    if (h) {
      if (h[1].length === 1 && !titled) {
        // The title block: a small ember line with the date, the title, then an ember rule.
        titled = true;
        out.push(new d.Paragraph({ style: 'Kicker', children: [new d.TextRun('MADE WITH FORGE  ·  ' + longDate().toUpperCase())] }));
        out.push(new d.Paragraph({ style: 'Title', children: inlineRuns(d, h[2]) }));
        continue;
      }
      const lvl = [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3, d.HeadingLevel.HEADING_4][h[1].length - 1];
      out.push(new d.Paragraph({ heading: lvl, children: inlineRuns(d, h[2]), keepNext: true }));
      continue;
    }
    if (/^\|/.test(t) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const row = s => s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      const rows = [row(t)];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(row(lines[i]));
      i--;
      const numeric = c => /^-?[$€£₹]?\s?-?[\d,]+(\.\d+)?%?$/.test(c.replace(/\*\*/g, ''));
      out.push(new d.Table({
        width: { size: 100, type: d.WidthType.PERCENTAGE },
        rows: rows.map((r, ri) => new d.TableRow({
          tableHeader: ri === 0,
          children: r.map(c => new d.TableCell({
            borders: { top: ri === 0 ? border(T.ink, 4) : cellBorder, bottom: ri === 0 ? border(T.ink, 4) : cellBorder, left: { style: d.BorderStyle.NONE, size: 0, color: 'auto' }, right: { style: d.BorderStyle.NONE, size: 0, color: 'auto' } },
            shading: ri === 0 ? { type: d.ShadingType.CLEAR, fill: T.ink, color: 'auto' } : ri % 2 === 0 ? { type: d.ShadingType.CLEAR, fill: T.tint, color: 'auto' } : undefined,
            margins: { top: 90, bottom: 90, left: 140, right: 140 },
            children: [new d.Paragraph({ spacing: { after: 0 }, alignment: ri > 0 && numeric(c) ? d.AlignmentType.RIGHT : d.AlignmentType.LEFT,
              children: inlineRuns(d, c, ri === 0 ? { bold: true, color: 'FFFFFF', size: 20 } : { size: 20 }) })]
          }))
        }))
      }));
      out.push(new d.Paragraph({ spacing: { after: 120 } }));
      continue;
    }
    const ul = /^(\s*)[-*+]\s+(.*)$/.exec(line), ol = /^(\s*)\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      const mm = ul || ol, level = Math.min(2, Math.floor(mm[1].length / 2));
      out.push(new d.Paragraph({ numbering: { reference: ul ? 'dots' : 'nums', level: level }, spacing: { after: 80 }, children: inlineRuns(d, mm[2]) }));
      continue;
    }
    if (/^>\s?/.test(t)) {
      out.push(new d.Paragraph({ children: inlineRuns(d, t.replace(/^>\s?/, ''), { italics: true, color: T.muted }), indent: { left: 360 },
        border: { left: border(T.ember, 18) }, spacing: { before: 120, after: 160 } }));
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(t)) { out.push(new d.Paragraph({ border: { bottom: border(T.line, 6) }, spacing: { after: 200 } })); continue; }
    const para = [t];
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#{1,4}\s|[-*+]\s|\d+[.)]\s|\||```|>)/.test(lines[i + 1].trim())) para.push(lines[++i].trim());
    out.push(new d.Paragraph({ children: inlineRuns(d, para.join(' ')) }));
  }
  const serif = { ascii: T.serif, hAnsi: T.serif, cs: T.serif };
  const heading = (id, name, size, o) => ({ id: id, name: name, basedOn: 'Normal', next: 'Normal', quickFormat: true,
    run: Object.assign({ font: serif, size: size, color: T.ink, bold: false }, o && o.run), paragraph: Object.assign({ spacing: { before: 360, after: 120 } }, o && o.paragraph) });
  const footer = new d.Footer({ children: [new d.Paragraph({ alignment: d.AlignmentType.CENTER, border: { top: border(T.line, 4) }, spacing: { before: 120 },
    children: [new d.TextRun({ text: plain(title) + '   ·   ', color: T.muted, size: 16 }), new d.TextRun({ children: ['Page ', d.PageNumber.CURRENT, ' of ', d.PageNumber.TOTAL_PAGES], color: T.muted, size: 16 })] })] });
  const doc = new d.Document({
    creator: 'Forge', title: plain(title) || 'Document',
    styles: {
      default: { document: { run: { font: 'Calibri', size: 22, color: T.ink2 }, paragraph: { spacing: { after: 140, line: 288 } } } },
      paragraphStyles: [
        { id: 'Kicker', name: 'Kicker', basedOn: 'Normal', next: 'Normal', run: { size: 16, bold: true, color: T.ember, characterSpacing: 30 }, paragraph: { spacing: { after: 120 } } },
        { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: serif, size: 60, color: T.ink },
          paragraph: { spacing: { after: 360, line: 240 }, border: { bottom: border(T.ember, 18, 8) } } },
        heading('Heading1', 'Heading 1', 40),
        heading('Heading2', 'Heading 2', 32, { paragraph: { spacing: { before: 400, after: 140 } } }),
        heading('Heading3', 'Heading 3', 25, { run: { font: { ascii: 'Calibri', hAnsi: 'Calibri' }, bold: true } }),
        heading('Heading4', 'Heading 4', 22, { run: { font: { ascii: 'Calibri', hAnsi: 'Calibri' }, bold: true, color: T.ember } })
      ],
      characterStyles: [{ id: 'Hyperlink', name: 'Hyperlink', basedOn: 'DefaultParagraphFont', run: { color: 'C2410C', underline: { type: d.UnderlineType.SINGLE, color: 'F2B8A2' } } }]
    },
    numbering: { config: [
      { reference: 'nums', levels: [0, 1, 2].map(l => ({ level: l, format: d.LevelFormat.DECIMAL, text: '%' + (l + 1) + '.', alignment: d.AlignmentType.START,
        style: { run: { color: T.ember, bold: true }, paragraph: { indent: { left: 540 * (l + 1), hanging: 320 } } } })) },
      { reference: 'dots', levels: [0, 1, 2].map(l => ({ level: l, format: d.LevelFormat.BULLET, text: ['■', '–', '·'][l], alignment: d.AlignmentType.START,
        style: { run: { color: T.ember, size: l === 0 ? 14 : 20 }, paragraph: { indent: { left: 460 * (l + 1), hanging: 300 } } } })) }
    ] },
    sections: [{ properties: { page: { margin: { top: 1300, right: 1300, bottom: 1300, left: 1300 } } }, footers: { default: footer }, children: out.length ? out : [new d.Paragraph('')] }]
  });
  save(await d.Packer.toBlob(doc), safeName(title, 'document') + '.docx');
}

// ---------------------------------------------------------------- Excel
// A title block (rows 1-2), the header in row 4 and the data from row 5 (XLSX_FIRST_ROW), so
// formulas made for the sheet (sheetForExport in app.js) point at the right rows.
export const XLSX_FIRST_ROW = 5;
const HEADER_ROW = XLSX_FIRST_ROW - 1;

function chartPng(sheet) {
  const ch = sheet.chart;
  if (!ch || typeof document === 'undefined') return null;
  const val = x => (x && typeof x === 'object' ? x.v : x);
  const rows = sheet.rows.map(r => ({ label: String(val(r[ch.label]) == null ? '' : val(r[ch.label])), v: Number(val(r[ch.value])) || 0 }));
  if (!rows.length) return null;
  const S = 2, W = 720, H = 420, pad = 48, c = document.createElement('canvas');
  if (!c.getContext) return null;
  c.width = W * S; c.height = H * S;
  const g = c.getContext('2d');
  if (!g) return null;
  g.scale(S, S);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#' + T.ink; g.font = '20px Georgia, serif';
  g.fillText(sheet.cols[ch.value].name, pad, 40);
  g.fillStyle = '#' + T.ember; g.fillRect(pad, 52, 36, 3);
  const max = Math.max(1, ...rows.map(r => r.v)), bw = (W - pad * 2) / rows.length, base = H - 56;
  g.strokeStyle = '#' + T.line; g.lineWidth = 1; g.beginPath(); g.moveTo(pad, base + 0.5); g.lineTo(W - pad, base + 0.5); g.stroke();
  rows.forEach((r, i) => {
    const h = Math.max(0, r.v) / max * (H - 150), x = pad + i * bw + bw * 0.18, y = base - h;
    g.fillStyle = '#' + T.ember; g.fillRect(x, y, bw * 0.64, h);
    g.textAlign = 'center';
    g.fillStyle = '#' + T.muted; g.font = '12px Segoe UI, sans-serif'; g.fillText(r.label.slice(0, 14), x + bw * 0.32, base + 20);
    g.fillStyle = '#' + T.ink; g.font = '600 12px Segoe UI, sans-serif'; g.fillText(Number(r.v).toLocaleString('en', { maximumFractionDigits: 2 }), x + bw * 0.32, y - 7);
  });
  return c.toDataURL('image/png');
}
const colLetter = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

/**
 * sheet: {title, cols:[{name, type:'text'|'num'|'calc', fmt, sym}], rows:[[{v, f}]], chart}
 * f is an Excel formula without "=" (for calculated cells). Totals use SUM.
 */
export async function exportXlsx(sheet) {
  const mod = await import('exceljs');
  const ExcelJS = mod.default || mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Forge';
  const name = String(sheet.title || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet';
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: HEADER_ROW, showGridLines: false }], properties: { defaultRowHeight: 20 } });
  const argb = h => 'FF' + h;
  const fill = h => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(h) } });
  const fmtOf = c => (c.fmt === 'money' ? '"' + (c.sym || '$') + '"#,##0.00' : '#,##0.##');
  const nCols = sheet.cols.length, first = XLSX_FIRST_ROW, last = first + sheet.rows.length - 1;
  const val = x => (x && typeof x === 'object' ? x.v : x);
  // widths from the longest value in each column
  ws.columns = sheet.cols.map((c, ci) => {
    const longest = Math.max(c.name.length, ...sheet.rows.map(r => String(val(r[ci]) == null ? '' : val(r[ci])).length));
    return { key: 'c' + ci, width: Math.min(46, Math.max(12, longest + 5)) };
  });
  // title block
  ws.mergeCells(1, 1, 1, Math.max(nCols, 2));
  const t = ws.getCell(1, 1);
  t.value = sheet.title || 'Spreadsheet';
  t.font = { name: 'Georgia', size: 18, color: { argb: argb(T.ink) } };
  ws.getRow(1).height = 30;
  ws.mergeCells(2, 1, 2, Math.max(nCols, 2));
  const sub = ws.getCell(2, 1);
  sub.value = 'MADE WITH FORGE  ·  ' + longDate().toUpperCase();
  sub.font = { size: 8, bold: true, color: { argb: argb(T.ember) } };
  ws.getRow(3).height = 8;
  // header
  const head = ws.getRow(HEADER_ROW);
  sheet.cols.forEach((c, ci) => {
    const cell = head.getCell(ci + 1);
    cell.value = c.name;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = fill(T.ink);
    cell.alignment = { vertical: 'middle', horizontal: c.type === 'text' ? 'left' : 'right', indent: 1 };
  });
  head.height = 24;
  // data, striped
  sheet.rows.forEach((r, ri) => {
    const row = ws.getRow(first + ri);
    r.forEach((cell, ci) => {
      const c = row.getCell(ci + 1), col = sheet.cols[ci];
      if (cell && cell.f) c.value = { formula: cell.f, result: cell.v };
      else c.value = cell && cell.v != null ? cell.v : cell;
      if (col.type !== 'text') c.numFmt = fmtOf(col);
      c.alignment = { vertical: 'middle', horizontal: col.type === 'text' ? 'left' : 'right', indent: 1 };
      c.font = { color: { argb: argb(T.ink2) } };
      c.border = { bottom: { style: 'thin', color: { argb: argb(T.line) } } };
      if (ri % 2 === 1) c.fill = fill(T.tint);
    });
    row.height = 21;
  });
  // totals
  const totalRow = ws.getRow(last + 1);
  sheet.cols.forEach((col, ci) => {
    const c = totalRow.getCell(ci + 1);
    c.fill = fill(T.blush);
    c.border = { top: { style: 'medium', color: { argb: argb(T.ember) } } };
    c.font = { bold: true, color: { argb: argb(T.ink) } };
    c.alignment = { vertical: 'middle', horizontal: ci === 0 ? 'left' : 'right', indent: 1 };
    if (ci === 0) { c.value = 'Total'; return; }
    const numeric = sheet.rows.some(r => typeof val(r[ci]) === 'number');
    if (!numeric || !sheet.rows.length) return;
    const L = colLetter(ci);
    c.value = { formula: 'SUM(' + L + first + ':' + L + last + ')' };
    c.numFmt = fmtOf(col);
  });
  totalRow.height = 24;
  if (sheet.rows.length) ws.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: last, column: nCols } };
  const png = chartPng(sheet);
  if (png) {
    const id = wb.addImage({ base64: png, extension: 'png' });
    ws.addImage(id, { tl: { col: nCols + 1, row: HEADER_ROW - 1 }, ext: { width: 540, height: 315 } });
  }
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } };
  ws.headerFooter = { oddFooter: '&8&K78716C' + name.replace(/&/g, '&&') + '  ·  Page &P of &N' };
  const buf = await wb.xlsx.writeBuffer();
  save(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), safeName(sheet.title, 'spreadsheet') + '.xlsx');
}
