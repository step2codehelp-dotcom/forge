// Builds Forge's design research data from UI UX Pro Max (MIT, github.com/nextlevelbuilder/ui-ux-pro-max-skill):
// the kinds of app with their style, page pattern, colours, type mood and mistakes to avoid, and the font
// pairings. Only the columns Forge uses are kept, shortened, and the styles and effects that break Forge's
// rules (glass blur, glows, neon, 3D) are left out.
//
// Usage: node scripts/design-data.mjs <folder with the CSV files and LICENSE> [commit]
// Writes src/engine/designdata.gen.js (loaded only when a build is designed) and src/engine/fonts.gen.js.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [dir, commit] = process.argv.slice(2);
if (!dir) { console.error('Usage: node scripts/design-data.mjs <data folder> [commit]'); process.exit(1); }
const here = dirname(fileURLToPath(import.meta.url));
const out = p => join(here, '..', 'src', 'engine', p);

function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const head = rows.shift().map(h => h.trim());
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}
const load = name => parseCsv(readFileSync(join(dir, name), 'utf8'));
// Plain text only: no control characters, no markup, one line, at most n characters.
const clean = (s, n) => {
  // "Hero > Features" keeps its order as an arrow; "<2s" reads as "under 2s".
  const t = String(s || '').replace(/\s*>\s*/g, ' → ').replace(/<\s*(?=\d)/g, 'under ').replace(/[\u0000-\u001f\u007f<>`]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t;
};
const HEX = /^#[0-9a-f]{6}$/i;

// Styles and effects Forge's kit and craft rules don't allow, or that need more than CSS.
const BAD_STYLE = /glass|aurora|neumorph|3d|hyperreal|cyberpunk|hud|sci-fi|spatial|retro-futur|chaos|maximalism|pixel art|anti-polish|chromatic/i;
const BAD_EFFECT = /glow|glass|blur|neon|parallax|chromatic|holograph|3d|aurora|gradient|haptic|particle|video|webgl|morph/i;
const parts = (s, bad) => String(s || '').split(/\s*[+,]\s*/).map(x => x.trim()).filter(x => x && !bad.test(x));

const products = load('products.csv'), colors = load('colors.csv'), reasoning = load('ui-reasoning.csv'), landing = load('landing.csv'), typo = load('typography.csv');
if (products.length !== colors.length || products.length !== reasoning.length) throw new Error('The tables have different lengths.');

const STOP = new Set(['app', 'apps', 'platform', 'general', 'online', 'e', 'non', 'web', 'website', 'site', 'page', 'management', 'system',
  'tool', 'tools', 'service', 'services', 'the', 'and', 'for', 'of', 'a', 'mobile', 'digital', 'smart', 'based', 'product', 'products', 'software']);
const PRODUCTS = products.map((p, i) => {
  const c = colors[i], u = reasoning[i];
  if (c['Product Type'] !== p['Product Type'] || u.UI_Category !== p['Product Type']) throw new Error('Row ' + (i + 1) + ' does not line up.');
  const words = new Set();
  (p['Product Type'] + ',' + p.Keywords).toLowerCase().split(/[,/()&]+/).map(k => k.replace(/[^a-z0-9 -]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(k => k && !STOP.has(k) && k.length > 1).forEach(k => words.add(k));
  const style = parts(p['Primary Style Recommendation'] + ',' + p['Secondary Styles'], BAD_STYLE).filter((x, j, a) => a.indexOf(x) === j).slice(0, 3).join(', ');
  const palette = [c.Primary, c.Accent, c.Background, c.Foreground].map(x => (HEX.test(x) ? x.toLowerCase() : ''));
  return [
    clean(p['Product Type'], 60), Array.from(words).slice(0, 24), clean(style, 120), clean(p['Landing Page Pattern'] || u.Recommended_Pattern, 80),
    clean(u.Color_Mood || p['Color Palette Focus'], 120), clean(p['Key Considerations'], 220), clean(u.Typography_Mood, 80),
    clean(parts(u.Key_Effects, BAD_EFFECT).join(', '), 100), clean(parts(u.Anti_Patterns, /^$/).join(', '), 120), palette
  ];
});
const PATTERNS = {};
landing.forEach(l => { PATTERNS[clean(l['Pattern Name'], 80)] = [clean(l['Section Order'], 200), clean(l['Primary CTA Placement'], 80)]; });
// A kind of app names its page pattern in its own words ("Social Proof-Focused + Trust"): find the pattern
// whose name, aliases or keywords say the same. Dashboards and apps without a landing page get none.
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const patternOf = said => {
  if (!said || /^n\/?a\b/i.test(said)) return '';
  const exact = landing.find(l => norm(l['Pattern Name']) === norm(said));
  if (exact) return clean(exact['Pattern Name'], 80);
  for (const part of said.split(/\s*\+\s*/).map(norm).filter(x => x.length > 3)) {
    const hit = landing.find(l => norm(l['Pattern Name']) === part) ||
      landing.find(l => (l.Aliases + ',' + l.Keywords).split(/[,;|]/).map(norm).includes(part));
    if (hit) return clean(hit['Pattern Name'], 80);
  }
  return '';
};
PRODUCTS.forEach((p, i) => p.push(patternOf(products[i]['Landing Page Pattern'] || reasoning[i].Recommended_Pattern)));

// Fonts: what each one is (body text must be a plain sans), and its Google Fonts weights.
const SERIF = ['Playfair Display', 'Cormorant Garamond', 'Libre Baskerville', 'Lora', 'Abril Fatface', 'Merriweather', 'Cormorant', 'Newsreader',
  'EB Garamond', 'Cinzel', 'Playfair Display SC', 'Libre Bodoni', 'Crimson Pro', 'Cormorant Infant', 'Bodoni Moda', 'Crimson Text', 'Source Serif 4',
  'Calistoga', 'Fraunces', 'Noto Serif JP', 'Noto Serif TC'];
const MONO = ['JetBrains Mono', 'Space Mono', 'Fira Code', 'Roboto Mono', 'Share Tech Mono', 'VT323', 'Press Start 2P'];
const SCRIPT = ['Caveat', 'Great Vibes', 'Amatic SC', 'Kalam', 'Patrick Hand'];
const DISPLAY = ['Bebas Neue', 'Anton', 'Righteous', 'Russo One', 'Orbitron', 'Syncopate', 'Lexend Mega', 'Poiret One', 'Fredoka', 'Baloo 2',
  'Comic Neue', 'Chakra Petch', 'Exo', 'Exo 2', 'Barlow Condensed', 'Syne', 'Abril Fatface'];
const kindOf = f => (MONO.includes(f) ? 'mono' : SCRIPT.includes(f) ? 'script' : SERIF.includes(f) ? 'serif' : DISPLAY.includes(f) ? 'display' : 'sans');
const LATIN = f => !/^Noto (Sans|Serif) (JP|KR|TC|SC|Arabic|Thai|Hebrew)|^Noto Naskh/.test(f);
const specs = {};
typo.forEach(t => {
  const url = t['Google Fonts URL'] || '';
  for (const m of url.matchAll(/family=([^&]+)/g)) {
    const spec = decodeURIComponent(m[1].replace(/\+/g, '%20')).replace(/ /g, '+');
    const name = spec.split(':')[0].replace(/\+/g, ' ');
    if (!/^[A-Za-z0-9 ]+$/.test(name) || !/^[A-Za-z0-9+]+(:[a-z,]+@[0-9;.,]+)?$/.test(spec)) continue;
    const weights = (spec.split('@')[1] || '').split(';').length;
    if (!specs[name] || weights > (specs[name].split('@')[1] || '').split(';').length) specs[name] = spec;
  }
});
const PAIRINGS = typo.filter(t => LATIN(t['Heading Font']) && LATIN(t['Body Font']) && specs[t['Heading Font']] && specs[t['Body Font']] && kindOf(t['Body Font']) === 'sans')
  .map(t => [clean(t['Font Pairing Name'], 40), t['Heading Font'], t['Body Font'], clean(t['Mood/Style Keywords'], 100), clean(t['Best For'], 120)]);
const FONT_SPECS = {};
PAIRINGS.forEach(p => [p[1], p[2]].forEach(f => { FONT_SPECS[f] = [specs[f], kindOf(f)]; }));

const license = readFileSync(join(dir, 'LICENSE'), 'utf8').trim();
if (!/MIT License/.test(license) || !/Next Level Builder/.test(license)) throw new Error('Unexpected LICENSE.');
const header = gen => '/*! ' + gen + ' Generated by scripts/design-data.mjs from UI UX Pro Max' + (commit ? ' (commit ' + commit + ')' : '') +
  ', github.com/nextlevelbuilder/ui-ux-pro-max-skill. Do not edit.\n\n@license\n' + license.replace(/\*\//g, '* /') + '\n*/\n';

writeFileSync(out('designdata.gen.js'), header('Design research data.') +
  '// PRODUCTS: [kind of app, keywords, style, page pattern (its words), colour mood, key points, type mood, effects, avoid,\n' +
  '//   [primary, accent, background, text], page pattern in PATTERNS (\'\' when none)]\n' +
  'export const PRODUCTS = ' + JSON.stringify(PRODUCTS) + ';\n' +
  '// PATTERNS: page pattern -> [section order, where the main button goes]\n' +
  'export const PATTERNS = ' + JSON.stringify(PATTERNS) + ';\n' +
  '// PAIRINGS: [name, heading font, body font, mood, best for]\n' +
  'export const PAIRINGS = ' + JSON.stringify(PAIRINGS) + ';\n' +
  '// The licence travels with the data as a string: the minifier drops comments.\n' +
  'export const LICENSE = ' + JSON.stringify('UI UX Pro Max design data, github.com/nextlevelbuilder/ui-ux-pro-max-skill\n\n' + license) + ';\n');
// The same notice is served with the site.
writeFileSync(join(here, '..', 'public', 'THIRD_PARTY_NOTICES.txt'),
  'Third-party material in Forge\n=============================\n\n' +
  'UI UX Pro Max (design research data: kinds of app, styles, palettes, page patterns, font pairings)\n' +
  'https://github.com/nextlevelbuilder/ui-ux-pro-max-skill' + (commit ? ' (commit ' + commit + ')' : '') + '\n' +
  'Forge keeps a shortened copy of some of its tables in src/engine/designdata.gen.js and src/engine/fonts.gen.js.\n\n' + license + '\n');
writeFileSync(out('fonts.gen.js'), header('Fonts from the design research font pairings.') +
  '// font -> [Google Fonts family spec, kind: sans | serif | mono | script | display]\n' +
  'export const FONT_SPECS = ' + JSON.stringify(FONT_SPECS, null, 0).replace(/\],"/g, '],\n  "').replace(/^\{/, '{\n  ').replace(/\}$/, '\n}') + ';\n');
console.log(PRODUCTS.filter(p => p[10]).length + ' with a page pattern; ' + PRODUCTS.length + ' kinds of app, ' + Object.keys(PATTERNS).length + ' page patterns, ' + PAIRINGS.length + ' font pairings, ' + Object.keys(FONT_SPECS).length + ' fonts');
