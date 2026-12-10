// Downloads: project ZIP (JSZip), slides (.pptx, PptxGenJS), documents (.docx, docx) and
// sheets (.xlsx, ExcelJS). Each library loads only when its button is pressed.

const EMBER = 'E8552A', INK = '1F1D1A', MUTED = '7A736A', LINE = 'E7E1D8';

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
  const n = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return n || fallback || 'forge-project';
}

// ---------------------------------------------------------------- ZIP
export async function downloadZip(files, name) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const dir = zip.folder(name);
  Object.keys(files).sort().forEach(p => { if (!p.startsWith('.forge/')) dir.file(p, files[p]); });
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  save(blob, name + '.zip');
  return blob.size;
}

// ---------------------------------------------------------------- PowerPoint
const plain = s => String(s == null ? '' : s).replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

export async function exportPptx(slides, title) {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';   // 13.33 x 7.5 in
  pptx.title = plain(title) || 'Presentation';
  pptx.company = 'Made with Forge';
  const n = slides.length;
  slides.forEach((s, i) => {
    const sl = pptx.addSlide();
    sl.background = { color: 'FFFFFF' };
    sl.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.12, h: 7.5, fill: { color: EMBER }, line: { color: EMBER } });
    sl.addText(plain(s.footer || 'Made with Forge'), { x: 0.6, y: 6.95, w: 9, h: 0.3, fontSize: 10, color: MUTED, fontFace: 'Segoe UI' });
    sl.addText((i + 1) + ' / ' + n, { x: 11.2, y: 6.95, w: 1.6, h: 0.3, fontSize: 10, color: MUTED, align: 'right', fontFace: 'Segoe UI' });
    if (s.kicker) sl.addText(plain(s.kicker).toUpperCase(), { x: 0.6, y: s.type === 'title' ? 2.2 : 0.45, w: 12, h: 0.35, fontSize: 12, bold: true, color: EMBER, charSpacing: 2, fontFace: 'Segoe UI' });
    if (s.type === 'title') {
      sl.addText(plain(s.title), { x: 0.6, y: 2.6, w: 12, h: 1.4, fontSize: 44, bold: true, color: INK, fontFace: 'Segoe UI', valign: 'top' });
      if (s.sub) sl.addText(plain(s.sub), { x: 0.6, y: 4.1, w: 11, h: 1, fontSize: 20, color: MUTED, fontFace: 'Segoe UI', valign: 'top' });
      return;
    }
    sl.addText(plain(s.title), { x: 0.6, y: 0.8, w: 12.1, h: 0.9, fontSize: 30, bold: true, color: INK, fontFace: 'Segoe UI', valign: 'top' });
    if (s.type === 'chart' && s.bars && s.bars.length) {
      sl.addChart(pptx.ChartType.bar, [{ name: plain(s.title), labels: s.bars.map(b => plain(b[0])), values: s.bars.map(b => Number(b[1]) || 0) }], {
        x: 0.6, y: 1.9, w: 12.1, h: 4.4, barDir: 'col', chartColors: [EMBER], showValue: true, dataLabelColor: INK,
        catAxisLabelColor: MUTED, valAxisLabelColor: MUTED, valGridLine: { color: LINE, size: 0.5 }, catAxisLabelFontSize: 12, dataLabelFontSize: 11
      });
      if (s.note) sl.addText(plain(s.note), { x: 0.6, y: 6.35, w: 12, h: 0.4, fontSize: 12, color: MUTED, fontFace: 'Segoe UI' });
    } else if (s.type === 'stats' && s.stats && s.stats.length) {
      const k = Math.min(4, s.stats.length), w = (12.1 - (k - 1) * 0.3) / k;
      s.stats.slice(0, 4).forEach((st, j) => {
        const x = 0.6 + j * (w + 0.3);
        sl.addShape(pptx.ShapeType.roundRect, { x: x, y: 2.2, w: w, h: 2.6, fill: { color: 'FBF7F2' }, line: { color: LINE }, rectRadius: 0.12 });
        sl.addText(plain(st[0]), { x: x + 0.2, y: 2.5, w: w - 0.4, h: 1.2, fontSize: 36, bold: true, color: EMBER, fontFace: 'Segoe UI' });
        sl.addText(plain(st[1]), { x: x + 0.2, y: 3.7, w: w - 0.4, h: 0.9, fontSize: 14, color: INK, fontFace: 'Segoe UI', valign: 'top' });
      });
      if (s.note) sl.addText(plain(s.note), { x: 0.6, y: 5.2, w: 12, h: 0.5, fontSize: 13, color: MUTED, fontFace: 'Segoe UI' });
    } else {
      const parts = [];
      (s.paras || []).forEach(p => parts.push({ text: plain(p), options: { fontSize: 18, color: MUTED, breakLine: true, paraSpaceAfter: 10 } }));
      (s.bullets || []).forEach(b => parts.push({ text: plain(b), options: { fontSize: 22, color: INK, bullet: { indent: 22 }, breakLine: true, paraSpaceAfter: 12 } }));
      if (parts.length) sl.addText(parts, { x: 0.6, y: 1.9, w: 12.1, h: 4.8, valign: 'top', fontFace: 'Segoe UI' });
    }
  });
  const blob = await pptx.write({ outputType: 'blob' });
  save(blob, safeName(title, 'slides') + '.pptx');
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

export async function exportDocx(markdown, title) {
  const d = await import('docx');
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const cellBorder = { style: d.BorderStyle.SINGLE, size: 4, color: 'D9D2C7' };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], t = line.trim();
    if (!t) continue;
    if (/^```/.test(t)) {
      const code = [];
      for (i++; i < lines.length && !/^```/.test(lines[i].trim()); i++) code.push(lines[i]);
      code.forEach(c => out.push(new d.Paragraph({ children: [new d.TextRun({ text: c || ' ', font: 'Consolas', size: 19 })], shading: { type: d.ShadingType.CLEAR, fill: 'F5F2ED', color: 'auto' } })));
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(t);
    if (h) {
      const lvl = [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3, d.HeadingLevel.HEADING_4][h[1].length - 1];
      out.push(new d.Paragraph({ heading: lvl, children: inlineRuns(d, h[2]) }));
      continue;
    }
    if (/^\|/.test(t) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const row = s => s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      const rows = [row(t)];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(row(lines[i]));
      i--;
      out.push(new d.Table({
        width: { size: 100, type: d.WidthType.PERCENTAGE },
        rows: rows.map((r, ri) => new d.TableRow({
          tableHeader: ri === 0,
          children: r.map(c => new d.TableCell({
            borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
            shading: ri === 0 ? { type: d.ShadingType.CLEAR, fill: 'F3EEE7', color: 'auto' } : undefined,
            children: [new d.Paragraph({ children: inlineRuns(d, c, ri === 0 ? { bold: true } : null) })]
          }))
        }))
      }));
      out.push(new d.Paragraph(''));
      continue;
    }
    const ul = /^(\s*)[-*+]\s+(.*)$/.exec(line), ol = /^(\s*)\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      const mm = ul || ol, level = Math.min(2, Math.floor(mm[1].length / 2));
      out.push(new d.Paragraph(ul ? { bullet: { level: level }, children: inlineRuns(d, mm[2]) } : { numbering: { reference: 'nums', level: level }, children: inlineRuns(d, mm[2]) }));
      continue;
    }
    if (/^>\s?/.test(t)) {
      out.push(new d.Paragraph({ children: inlineRuns(d, t.replace(/^>\s?/, ''), { italics: true, color: '6B645B' }), indent: { left: 400 } }));
      continue;
    }
    if (/^(-{3,}|\*{3,})$/.test(t)) { out.push(new d.Paragraph({ thematicBreak: true })); continue; }
    const para = [t];
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#{1,4}\s|[-*+]\s|\d+[.)]\s|\||```|>)/.test(lines[i + 1].trim())) para.push(lines[++i].trim());
    out.push(new d.Paragraph({ children: inlineRuns(d, para.join(' ')), spacing: { after: 120 } }));
  }
  const doc = new d.Document({
    creator: 'Forge', title: plain(title) || 'Document',
    styles: { default: { document: { run: { font: 'Calibri', size: 22, color: INK } } } },
    numbering: { config: [{ reference: 'nums', levels: [0, 1, 2].map(l => ({ level: l, format: d.LevelFormat.DECIMAL, text: '%' + (l + 1) + '.', alignment: d.AlignmentType.START, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } })) }] },
    sections: [{ children: out.length ? out : [new d.Paragraph('')] }]
  });
  save(await d.Packer.toBlob(doc), safeName(title, 'document') + '.docx');
}

// ---------------------------------------------------------------- Excel
function chartPng(sheet) {
  const ch = sheet.chart;
  if (!ch || typeof document === 'undefined') return null;
  const val = x => (x && typeof x === 'object' ? x.v : x);
  const rows = sheet.rows.map(r => ({ label: String(val(r[ch.label]) == null ? '' : val(r[ch.label])), v: Number(val(r[ch.value])) || 0 }));
  if (!rows.length) return null;
  const W = 720, H = 420, pad = 48, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#' + INK; g.font = '600 18px Segoe UI, sans-serif';
  g.fillText(sheet.cols[ch.value].name, pad, 32);
  const max = Math.max(1, ...rows.map(r => r.v)), bw = (W - pad * 2) / rows.length;
  rows.forEach((r, i) => {
    const h = Math.max(0, r.v) / max * (H - 130), x = pad + i * bw + bw * 0.15, y = H - 60 - h;
    g.fillStyle = '#' + EMBER; g.fillRect(x, y, bw * 0.7, h);
    g.fillStyle = '#' + MUTED; g.font = '12px Segoe UI, sans-serif'; g.textAlign = 'center';
    g.fillText(r.label.slice(0, 14), x + bw * 0.35, H - 40);
    g.fillStyle = '#' + INK; g.fillText(String(Math.round(r.v * 100) / 100), x + bw * 0.35, y - 6);
  });
  return c.toDataURL('image/png');
}
const colLetter = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

/**
 * sheet: {title, cols:[{name, type:'text'|'num'|'calc', fmt}], rows:[[{v, f}]], chart}
 * f is an Excel formula without "=" (for calculated cells). Totals use SUM.
 */
export async function exportXlsx(sheet) {
  const mod = await import('exceljs');
  const ExcelJS = mod.default || mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Forge';
  const ws = wb.addWorksheet(String(sheet.title || 'Sheet').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet', { views: [{ state: 'frozen', ySplit: 1 }] });
  const fmtOf = c => (c.fmt === 'money' ? '"$"#,##0.00' : '#,##0.##');
  ws.columns = sheet.cols.map((c, i) => ({ header: c.name, key: 'c' + i, width: Math.min(40, Math.max(12, c.name.length + 4)) }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FF' + INK } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3EEE7' } };
  head.border = { bottom: { style: 'thin', color: { argb: 'FF' + EMBER } } };
  sheet.rows.forEach((r, ri) => {
    const row = ws.getRow(ri + 2);
    r.forEach((cell, ci) => {
      const c = row.getCell(ci + 1), col = sheet.cols[ci];
      if (cell && cell.f) c.value = { formula: cell.f, result: cell.v };
      else c.value = cell && cell.v != null ? cell.v : cell;
      if (col.type !== 'text') c.numFmt = fmtOf(col);
    });
  });
  const last = sheet.rows.length + 1, totalRow = ws.getRow(last + 1);
  totalRow.getCell(1).value = 'Total';
  sheet.cols.forEach((col, ci) => {
    if (ci === 0) return;
    const numeric = sheet.rows.some(r => typeof (r[ci] && r[ci].v != null ? r[ci].v : r[ci]) === 'number');
    if (!numeric) return;
    const L = colLetter(ci);
    totalRow.getCell(ci + 1).value = { formula: 'SUM(' + L + '2:' + L + last + ')' };
    totalRow.getCell(ci + 1).numFmt = fmtOf(col);
  });
  totalRow.font = { bold: true };
  totalRow.border = { top: { style: 'thin', color: { argb: 'FF' + LINE } } };
  const png = chartPng(sheet);
  if (png) {
    const id = wb.addImage({ base64: png, extension: 'png' });
    ws.addImage(id, { tl: { col: sheet.cols.length + 1, row: 1 }, ext: { width: 540, height: 315 } });
  }
  const buf = await wb.xlsx.writeBuffer();
  save(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), safeName(sheet.title, 'spreadsheet') + '.xlsx');
}
