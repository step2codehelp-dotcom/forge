// Paper mode's figures (PaperOrchestra's plotting agent). The model only plans a figure as data: a bar
// chart, a line chart or an overview diagram, with every number copied from the author's notes. Forge
// checks each number against the notes (a figure with a number that isn't there is dropped), then draws
// the figure itself: SVG for the Paper tab, PDF and Word, and pgfplots/TikZ for LaTeX, so the paper.tex
// compiles with no image files. Nothing the model writes is run as code.
// Colours: the first three slots of a validated categorical palette (colour-blind safe on white); two of
// them are under 3:1 on white, so every bar and line end carries a printed label.

export const FIG_COLORS = ['#257de0', '#f47230', '#00b894'];
const INK = '#191919', INK2 = '#5c5c5c', GRID = '#e8e8e8', FONT = 'Helvetica, Arial, sans-serif';
const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------- the plotting agent
export function figureSystem() {
  return [
    'You are the plotting agent of Forge Paper. Plan the figures of a research paper from the author\'s notes.',
    'Reply with ONE JSON object and nothing else: {"figures": [ ... ]}. Each figure is one of:',
    '- bar chart, to compare values across categories: {"kind": "bar", "section": "...", "caption": "...", "x_label": "...", "y_label": "...", "categories": ["A", "B"], "series": [{"name": "...", "values": [1.5, 2]}]}',
    '- line chart, for a value that changes over a numeric x such as epochs, sizes or years: {"kind": "line", "section": "...", "caption": "...", "x_label": "...", "y_label": "...", "x": [1, 2, 3], "series": [{"name": "...", "values": [0.5, 0.6, 0.7]}]}',
    '- overview diagram of the method or framework, as 3 to 6 steps: {"kind": "flow", "section": "...", "caption": "...", "steps": ["short label", "..."]}',
    'Rules:',
    '- Copy every number exactly from the author\'s notes. Never estimate, convert, round differently or invent a value. A chart needs at least two values from the notes.',
    '- 1 to 3 series per chart, 2 to 8 categories, each series with one value per category (or per x).',
    '- At most 3 figures. With no numbers in the notes, plan at most one overview diagram, or none.',
    '- "section" is the exact name of the section the figure belongs in, from the outline.',
    '- The caption says what the figure shows in one or two sentences. Don\'t start it with "Figure 1".',
    '- Step labels: 1 to 4 words each.'
  ].join('\n');
}
export function figurePrompt(o) {
  return ['# The paper', 'Title: ' + o.outline.title, 'Sections: ' + o.outline.sections.map(s => s.name).join(', '), '',
    '# The author\'s notes', String(o.notes || '').slice(0, 9000), '', '# Your task now', 'Plan the figures. Reply with the JSON only.'].join('\n');
}
/** The numbers in a text, as they compare (91.20 and 91.2 are the same; 1,200 is 1200). */
export function numbersIn(text) {
  return new Set((String(text || '').replace(/(\d),(?=\d{3}\b)/g, '$1').match(/-?\d+(?:\.\d+)?/g) || []).map(n => String(parseFloat(n))));
}
const firstJson = text => {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, ''), start = t.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) { try { return JSON.parse(t.slice(start, i + 1)); } catch (e) { return null; } }
  }
  return null;
};
/**
 * The figures from the plotting agent's answer that pass the checks, numbered in the order of the
 * sections they belong to: { figures, dropped: [{ caption, why }] }.
 */
export function parseFigures(text, o) {
  const j = firstJson(text), names = o.outline.sections.map(s => s.name), have = numbersIn(o.notes);
  const out = [], dropped = [];
  const drop = (f, why) => dropped.push({ caption: clip(f && f.caption, 120) || 'A figure', why: why });
  const section = n => names.find(x => x.toLowerCase() === clip(n, 80).toLowerCase()) ||
    names.find(x => /result|experiment|evaluation/i.test(x)) || names.find(x => /method|approach/i.test(x)) || names[Math.min(1, names.length - 1)];
  (j && Array.isArray(j.figures) ? j.figures : []).slice(0, 5).forEach(f => {
    if (!f || typeof f !== 'object') return;
    const kind = ['bar', 'line', 'flow'].includes(f.kind) ? f.kind : null;
    const base = { kind: kind, section: section(f.section), caption: clip(f.caption, 400).replace(/^(figure|fig\.?)\s*\d*\s*[:.]\s*/i, '') };
    if (!kind) return drop(f, 'not a bar chart, line chart or diagram');
    if (!base.caption) return drop(f, 'no caption');
    if (kind === 'flow') {
      const steps = (Array.isArray(f.steps) ? f.steps : []).map(s => clip(s, 32)).filter(Boolean);
      if (steps.length < 3 || steps.length > 6) return drop(f, 'a diagram needs 3 to 6 steps');
      if (out.some(x => x.kind === 'flow')) return drop(f, 'only one overview diagram');
      return out.push(Object.assign(base, { steps: steps }));
    }
    const series = (Array.isArray(f.series) ? f.series : []).slice(0, 3).map(s => ({ name: clip(s && s.name, 40), values: (s && Array.isArray(s.values) ? s.values : []).map(Number) }));
    const xs = kind === 'bar' ? (Array.isArray(f.categories) ? f.categories : []).map(c => clip(c, 28)) : (Array.isArray(f.x) ? f.x : []).map(Number);
    if (!series.length) return drop(f, 'no data');
    if (xs.length < 2 || xs.length > (kind === 'bar' ? 8 : 24)) return drop(f, kind === 'bar' ? 'needs 2 to 8 categories' : 'needs 2 to 24 points');
    if (series.some(s => s.values.length !== xs.length || s.values.some(v => !Number.isFinite(v)))) return drop(f, 'the values don\'t line up with the categories');
    const nums = series.flatMap(s => s.values).concat(kind === 'line' ? xs : []);
    const missing = nums.filter(v => !have.has(String(v)));
    if (kind === 'line' && xs.some(v => !Number.isFinite(v))) return drop(f, 'the x values aren\'t numbers');
    if (missing.length) return drop(f, 'these values aren\'t in your notes: ' + [...new Set(missing)].slice(0, 5).join(', '));
    out.push(Object.assign(base, { x_label: clip(f.x_label, 60), y_label: clip(f.y_label, 60), series: series.map((s, i) => ({ name: s.name || 'Series ' + (i + 1), values: s.values })),
      [kind === 'bar' ? 'categories' : 'x']: xs }));
  });
  const order = n => names.indexOf(n);
  const figs = out.slice(0, 3).sort((a, b) => order(a.section) - order(b.section)).map((f, i) => Object.assign(f, { id: 'fig' + (i + 1) }));
  return { figures: figs, dropped: dropped };
}

// ---------------------------------------------------------------- drawing (SVG)
function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
const fmt = v => (Math.abs(v) >= 1000 ? v.toLocaleString('en-US') : String(+v.toFixed(4)));
const textEl = (x, y, s, o) => '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '"' + (o || '') + '>' + xmlEsc(s) + '</text>';
function frame(w, h, body) {
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" font-family="' + FONT + '">' +
    '<rect width="' + w + '" height="' + h + '" fill="#ffffff"/>' + body + '</svg>';
}
function legend(series, x, y) {
  if (series.length < 2) return '';
  let h = '', at = x;
  series.forEach((s, i) => {
    h += '<rect x="' + at + '" y="' + (y - 9) + '" width="10" height="10" rx="2" fill="' + FIG_COLORS[i] + '"/>' + textEl(at + 15, y, s.name, ' font-size="12" fill="' + INK + '"');
    at += 28 + s.name.length * 6.6;
  });
  return h;
}
function axes(o) {
  const { L, R, T, B, W, H, max, xl, yl } = o;
  let h = '';
  for (let k = 0; k <= 4; k++) {
    const v = max * k / 4, y = H - B - (H - T - B) * k / 4;
    h += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="' + (k ? GRID : '#b5b5b5') + '" stroke-width="1"/>' +
      textEl(L - 8, y + 4, fmt(v), ' font-size="11" fill="' + INK2 + '" text-anchor="end"');
  }
  if (xl) h += textEl(L + (W - L - R) / 2, H - 8, xl, ' font-size="12" fill="' + INK2 + '" text-anchor="middle"');
  if (yl) h += '<text transform="translate(16 ' + ((T + H - B) / 2).toFixed(1) + ') rotate(-90)" font-size="12" fill="' + INK2 + '" text-anchor="middle">' + xmlEsc(yl) + '</text>';
  return h;
}
function barSVG(f) {
  const W = 640, H = 340, L = 62, R = 16, T = f.series.length > 1 ? 40 : 22, B = 54;
  const max = niceMax(Math.max(...f.series.flatMap(s => s.values), 0) * 1.08);
  const n = f.categories.length, groupW = (W - L - R) / n, gap = 2;
  const barW = Math.min(46, (groupW * 0.72 - gap * (f.series.length - 1)) / f.series.length);
  let h = axes({ L, R, T, B, W, H, max, xl: f.x_label, yl: f.y_label }) + legend(f.series, L, 22);
  const y0 = H - B, scale = (H - T - B) / max;
  f.categories.forEach((c, ci) => {
    const gx = L + groupW * ci + (groupW - (barW * f.series.length + gap * (f.series.length - 1))) / 2;
    f.series.forEach((s, si) => {
      const v = Math.max(0, s.values[ci]), bh = v * scale, x = gx + si * (barW + gap), y = y0 - bh, r = Math.min(4, barW / 2, bh);
      // a 4px rounded data end, square at the baseline
      h += '<path d="M' + x.toFixed(1) + ' ' + y0 + 'V' + (y + r).toFixed(1) + 'Q' + x.toFixed(1) + ' ' + y.toFixed(1) + ' ' + (x + r).toFixed(1) + ' ' + y.toFixed(1) +
        'H' + (x + barW - r).toFixed(1) + 'Q' + (x + barW).toFixed(1) + ' ' + y.toFixed(1) + ' ' + (x + barW).toFixed(1) + ' ' + (y + r).toFixed(1) + 'V' + y0 + 'Z" fill="' + FIG_COLORS[si] + '"/>' +
        textEl(x + barW / 2, y - 5, fmt(s.values[ci]), ' font-size="11" fill="' + INK + '" text-anchor="middle"');
    });
    h += textEl(L + groupW * ci + groupW / 2, y0 + 18, clip(c, Math.max(6, Math.floor(groupW / 7))), ' font-size="12" fill="' + INK + '" text-anchor="middle"');
  });
  return frame(W, H, h);
}
function lineSVG(f) {
  const W = 640, H = 340, L = 62, R = f.series.length > 1 ? 96 : 24, T = f.series.length > 1 ? 40 : 22, B = 54;
  const max = niceMax(Math.max(...f.series.flatMap(s => s.values), 0) * 1.08);
  const xmin = Math.min(...f.x), xmax = Math.max(...f.x), sx = v => L + (xmax === xmin ? 0.5 : (v - xmin) / (xmax - xmin)) * (W - L - R), sy = v => H - B - (H - T - B) * v / max;
  let h = axes({ L, R, T, B, W, H, max, xl: f.x_label, yl: f.y_label }) + legend(f.series, L, 22);
  const ticks = f.x.length <= 8 ? f.x : f.x.filter((v, i) => i % Math.ceil(f.x.length / 8) === 0);
  ticks.forEach(v => { h += textEl(sx(v), H - B + 18, fmt(v), ' font-size="11" fill="' + INK2 + '" text-anchor="middle"'); });
  f.series.forEach((s, si) => {
    const pts = f.x.map((v, i) => sx(v).toFixed(1) + ',' + sy(s.values[i]).toFixed(1));
    h += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + FIG_COLORS[si] + '" stroke-width="2" stroke-linejoin="round"/>';
    f.x.forEach((v, i) => { h += '<circle cx="' + sx(v).toFixed(1) + '" cy="' + sy(s.values[i]).toFixed(1) + '" r="4" fill="' + FIG_COLORS[si] + '" stroke="#ffffff" stroke-width="2"/>'; });
    const last = s.values.length - 1;
    h += textEl(sx(f.x[last]) + 8, sy(s.values[last]) + 4, fmt(s.values[last]) + (f.series.length > 1 ? ' ' + clip(s.name, 12) : ''), ' font-size="11" fill="' + INK + '"');
  });
  return frame(W, H, h);
}
function wrap(label, width) {
  const words = label.split(' '), lines = [''];
  words.forEach(w => { const cur = lines[lines.length - 1]; if (cur && (cur + ' ' + w).length > width) lines.push(w); else lines[lines.length - 1] = cur ? cur + ' ' + w : w; });
  return lines.slice(0, 3);
}
function flowSVG(f) {
  const n = f.steps.length, W = 640, H = 160, gapX = 24, boxW = (W - 24 - gapX * (n - 1)) / n, boxH = 88, y = (H - boxH) / 2;
  let h = '<defs><marker id="fa" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="' + INK2 + '"/></marker></defs>';
  f.steps.forEach((s, i) => {
    const x = 12 + i * (boxW + gapX), lines = wrap(s, Math.max(7, Math.floor(boxW / 9.4)));
    h += '<rect x="' + x.toFixed(1) + '" y="' + y + '" width="' + boxW.toFixed(1) + '" height="' + boxH + '" rx="8" fill="#eef5fd" stroke="' + FIG_COLORS[0] + '" stroke-width="1.5"/>';
    lines.forEach((ln, li) => { h += textEl(x + boxW / 2, y + boxH / 2 + (li - (lines.length - 1) / 2) * 20 + 6, ln, ' font-size="17" fill="' + INK + '" text-anchor="middle"'); });
    if (i < n - 1) h += '<line x1="' + (x + boxW + 3).toFixed(1) + '" x2="' + (x + boxW + gapX - 3).toFixed(1) + '" y1="' + (H / 2) + '" y2="' + (H / 2) + '" stroke="' + INK2 + '" stroke-width="1.5" marker-end="url(#fa)"/>';
  });
  return frame(W, H, h);
}
/** The figure as an SVG document. */
export function figureSVG(f) { return f.kind === 'bar' ? barSVG(f) : f.kind === 'line' ? lineSVG(f) : flowSVG(f); }
/** The figure as a data URL, for an image line in the paper's Markdown (kept, so a redrawn draft reuses it). */
const urls = new Map();
export function figureDataUrl(f) {
  const id = JSON.stringify(f);
  if (!urls.has(id)) { if (urls.size > 60) urls.clear(); urls.set(id, dataUrl(f)); }
  return urls.get(id);
}
function dataUrl(f) {
  const bytes = new TextEncoder().encode(figureSVG(f));
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'data:image/svg+xml;base64,' + btoa(bin);
}

// ---------------------------------------------------------------- LaTeX (pgfplots and TikZ)
const TEX_ESC = { '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
// Characters models often write that pdfLaTeX can't print: each becomes LaTeX (Overleaf showed
// "Unicode character U+202F" errors for a real paper). Run it after escaping.
const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi o pi rho varsigma sigma tau upsilon phi chi psi omega'.split(' ');
const UNI = {
  ' ': '~', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': '~', ' ': ' ', ' ': '\\,', ' ': '\\,', ' ': '\\,', ' ': ' ',
  '​': '', '‌': '', '‍': '', '⁠': '', '﻿': '', '­': '',
  '‐': '-', '‑': '-', '‒': '--', '–': '--', '—': '---', '―': '---', '−': '\\ensuremath{-}',
  '‘': '`', '’': "'", '‚': ',', '“': '``', '”': "''", '„': ',,', '′': "'", '″': "''",
  '…': '\\ldots{}', '•': '\\textbullet{}', '·': '\\ensuremath{\\cdot}', '×': '\\ensuremath{\\times}', '÷': '\\ensuremath{\\div}',
  '±': '\\ensuremath{\\pm}', '≤': '\\ensuremath{\\leq}', '≥': '\\ensuremath{\\geq}', '≠': '\\ensuremath{\\neq}', '≈': '\\ensuremath{\\approx}',
  '∼': '\\ensuremath{\\sim}', '∞': '\\ensuremath{\\infty}', '→': '\\ensuremath{\\rightarrow}', '←': '\\ensuremath{\\leftarrow}', '↔': '\\ensuremath{\\leftrightarrow}',
  '⇒': '\\ensuremath{\\Rightarrow}', '∈': '\\ensuremath{\\in}', '∑': '\\ensuremath{\\sum}', '√': '\\ensuremath{\\surd}', '∂': '\\ensuremath{\\partial}',
  '°': '\\ensuremath{^\\circ}', 'µ': '\\ensuremath{\\mu}', '²': '\\ensuremath{^2}', '³': '\\ensuremath{^3}', '¹': '\\ensuremath{^1}',
  '‰': '\\textperthousand{}', '€': 'EUR', '™': '\\texttrademark{}', '®': '\\textregistered{}', '©': '\\textcopyright{}'
};
GREEK.forEach((g, i) => { if (g !== 'o' && g !== 'varsigma') UNI[String.fromCharCode(0x3b1 + i)] = '\\ensuremath{\\' + g + '}'; });
['Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega'].forEach(g => {
  UNI[String.fromCharCode(0x391 + GREEK.indexOf(g.toLowerCase()))] = '\\ensuremath{\\' + g + '}';
});
/** Text for pdfLaTeX: known symbols become LaTeX; other symbols, emoji and scripts it can't print are left out. */
export function texUnicode(s) {
  return String(s || '').replace(/[^\x00-\x7f]/gu, c => c in UNI ? UNI[c]
    : /[À-ɏḀ-ỿ]/.test(c) ? c        // accented Latin letters: pdfLaTeX's UTF-8 input handles these
    : '');
}
const tex = s => texUnicode(String(s || '').replace(/[\\&%$#_{}~^]/g, c => TEX_ESC[c]));
/** Preamble lines the figures need (colours defined once). */
export function figurePreamble() {
  return ['\\usepackage{pgfplots}', '\\usepackage{adjustbox}', '\\pgfplotsset{compat=1.17}', '\\usetikzlibrary{arrows.meta,positioning}',
    ...FIG_COLORS.map((c, i) => '\\definecolor{fseries' + (i + 1) + '}{HTML}{' + c.slice(1).toUpperCase() + '}')].join('\n');
}
/**
 * The figure environment for paper.tex, with \label{fig:<id>}. `caption` is already LaTeX. Options: `wide`
 * (two-column formats: a diagram spans both columns), `description` (ACM's text description of the figure).
 */
export function figureTex(f, caption, opts) {
  const o = opts || {}, name = o.wide && f.kind === 'flow' && f.steps.length > 3 ? 'figure*' : 'figure';
  const env = ['\\begin{' + name + '}[t]', '\\centering'];
  if (f.kind === 'flow') {
    const nodes = f.steps.map((s, i) => '\\node[box' + (i ? ', right=of s' + i : '') + '] (s' + (i + 1) + ') {' + tex(s) + '};');
    const arrows = f.steps.slice(1).map((s, i) => '\\draw[-{Stealth}] (s' + (i + 1) + ') -- (s' + (i + 2) + ');');
    env.push('\\begin{adjustbox}{max width=\\linewidth}', '\\begin{tikzpicture}[node distance=5mm, box/.style={draw=fseries1, fill=fseries1!8, rounded corners=2pt, align=center, font=\\small, text width=2.2cm, minimum height=1.1cm}]',
      ...nodes, ...arrows, '\\end{tikzpicture}', '\\end{adjustbox}');
  } else {
    const bar = f.kind === 'bar', xs = bar ? f.categories.map((c, i) => i + 1) : f.x;
    const opts = ['width=0.95\\linewidth', 'height=5.2cm', 'ymin=0', 'tick label style={font=\\scriptsize}', 'label style={font=\\small}',
      'ymajorgrids', 'grid style={black!10}', 'axis lines*=left'];
    if (f.x_label) opts.push('xlabel={' + tex(f.x_label) + '}');
    if (f.y_label) opts.push('ylabel={' + tex(f.y_label) + '}');
    if (bar) opts.push('ybar', 'bar width=' + Math.max(4, Math.round(18 / f.series.length)) + 'pt', 'xtick={' + xs.join(',') + '}', 'xticklabels={' + f.categories.map(c => '{' + tex(c) + '}').join(',') + '}',
      'enlarge x limits=' + (f.categories.length > 4 ? '0.12' : '0.25'), 'nodes near coords', 'nodes near coords style={font=\\tiny}');
    if (f.series.length > 1) opts.push('legend style={at={(0.5,1.03)}, anchor=south, legend columns=-1, draw=none, font=\\scriptsize}');
    env.push('\\begin{tikzpicture}', '\\begin{axis}[' + opts.join(', ') + ']');
    f.series.forEach((s, i) => {
      const style = bar ? 'fill=fseries' + (i + 1) + ', draw=none' : 'color=fseries' + (i + 1) + ', mark=*, line width=1pt, mark size=1.6pt';
      env.push('\\addplot[' + style + '] coordinates {' + xs.map((x, k) => '(' + x + ',' + s.values[k] + ')').join(' ') + '};');
    });
    if (f.series.length > 1) env.push('\\legend{' + f.series.map(s => tex(s.name)).join(',') + '}');
    env.push('\\end{axis}', '\\end{tikzpicture}');
  }
  if (o.description) env.push('\\Description{' + o.description + '}');
  env.push('\\caption{' + caption + '}', '\\label{fig:' + f.id + '}', '\\end{' + name + '}');
  return env.join('\n');
}
