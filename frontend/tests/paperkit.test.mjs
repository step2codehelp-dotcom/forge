import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as PK from '../src/engine/paperkit.js';
import * as PA from '../src/engine/paper.js';
import * as VN from '../src/engine/venues.js';
import { docxText, pdfLines, bodySize, kindOf } from '../src/engine/readfile.js';

test('the reviewer score in plain words: bands, parts and the weakest one', () => {
  assert.equal(PK.bandPlain(84).label, 'Ready to submit');
  assert.equal(PK.bandPlain(67).label, 'Small fixes needed');
  assert.equal(PK.bandPlain(55).label, 'Big fixes needed');
  assert.equal(PK.bandPlain(30).label, 'Not ready yet');
  const parts = PK.scoreParts({ scores: { depth: 58, execution: 60, flow: 64, clarity: 66, evidence: 54, style: 68 } });
  assert.equal(parts.length, 6);
  assert.deepEqual(parts.filter(p => p.weakest).map(p => p.name), ['Proof and references']);
  assert.ok(parts.every(p => p.ask && p.weight > 0));
  assert.match(PK.roundsText([{ score: 58, kept: true }, { score: 67, kept: true }]), /58 to 67/);
});

test('your sources: IEEE, APA and Harvard lists and .bib files are read, and the same paper is added once', () => {
  const ieee = PK.refsFromText('References\n[1] A. Vaswani, N. Shazeer, and N. Parmar, "Attention is all you need," in Proc. NeurIPS, 2017.\n' +
    '[2] K. He, X. Zhang, S. Ren, and J. Sun, "Deep residual learning for image\nrecognition," in Proc. CVPR, 2016. doi: 10.1109/CVPR.2016.90.');
  assert.deepEqual(ieee.map(r => [r.title, r.year]), [['Attention is all you need', 2017], ['Deep residual learning for image recognition', 2016]]);
  assert.equal(ieee[1].doi, '10.1109/CVPR.2016.90');
  const apa = PK.refsFromText('LeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436–444. https://doi.org/10.1038/nature14539\n' +
    'Smith, J. 2018. A made up study of everything in the world. Journal of Nothing, 3(2).');
  assert.deepEqual(apa.map(r => [r.title, r.year]), [['Deep learning', 2015], ['A made up study of everything in the world', 2018]]);
  const bib = PK.refsFromText('@inproceedings{v, title = {Attention Is All You Need}, author = {Vaswani, Ashish}, year = 2017}\n@string{foo = "bar"}\n' +
    '@article{he, title="Deep Residual {L}earning", author="He, Kaiming", year={2016}, doi={10.1109/CVPR.2016.90}}');
  assert.deepEqual(bib.map(r => r.title), ['Attention Is All You Need', 'Deep Residual Learning']);
  assert.equal(PK.addSources(ieee, bib, 40).length, 2, 'a paper with the same title or DOI is added once');
  assert.equal(PK.addSources(ieee, apa, 40).length, 4);
});

const DRAFT = `Smart Irrigation with Low-Cost Sensors
A. Student, B. Friend
Abstract—We present a groundbreaking low-cost irrigation system. It's cheap and it works [1]. The system reduced water use by 31% in a field trial.
Index Terms—IoT, irrigation, sensors
I. INTRODUCTION
Farmers waste water [1], [2]. Prior work used costly sensors [3]-[4]. We build a cheap one.
II. METHOD
We used soil moisture sensors and an ESP32 board. The board reads the sensor every minute and sends the value to a server that decides when to open the valve based on a threshold that was tuned in the lab over several weeks by the team using many tests and trials in many conditions and seasons.
III. RESULTS
Water use dropped by 31% [9].
REFERENCES
[1] A. Vaswani, N. Shazeer, "Attention is all you need," in Proc. NeurIPS, 2017.
[2] K. He et al., "Deep residual learning for image recognition," in CVPR, 2016.
[3] J. Fake, "A made up study of irrigation in space," J. Nothing, 2020.
[4] B. Real, "Soil moisture sensing at low cost," Sensors, 2019.
[5] C. Unused, "Never cited paper about crops," 2018.`;

test('check my paper: the draft is split, and missing citations, unused references and format problems are found', () => {
  const d = PK.splitDraft(DRAFT, 'paper.pdf');
  assert.equal(d.title, 'Smart Irrigation with Low-Cost Sensors');
  assert.match(d.abstract, /^We present/);
  assert.equal(d.keywords, 'IoT, irrigation, sensors');
  assert.deepEqual(d.sections.map(s => s.name), ['Introduction', 'Method', 'Results']);
  const refs = PK.refsFromText(d.refsText);
  assert.equal(refs.length, 5);
  const found = PK.draftChecks(d, VN.venueOf('ieee-conf'), refs).map(c => c.title + ' ' + c.detail).join('\n');
  assert.match(found, /\[9\]/);
  assert.match(found, /5/);
  assert.match(found, /Conclusion/);
  assert.match(found, /AI/);
  const tex = PK.splitDraft('\\title{A Tex Paper}\\begin{document}\\begin{abstract} We study things \\cite{a,b}. \\end{abstract}\n\\section{Introduction} Hello \\cite{a}.\n\\section{Conclusion} Done.\n\\end{document}', 'p.tex');
  assert.equal(tex.title, 'A Tex Paper');
  assert.deepEqual(tex.sections.map(s => s.name), ['Introduction', 'Conclusion']);
  const report = PK.checkReport({ name: 'paper.pdf', doc: d, refs: refs.map((r, i) => ({ n: i + 1, raw: r.raw, title: r.title, status: i === 2 ? 'not_found' : 'found', note: i === 2 ? 'Not found.' : '',
    paper: i === 2 ? null : { title: r.title, year: r.year } })),
    rules: PK.draftChecks(d, VN.venueOf('ieee-conf'), refs), review: { score: 61, scores: { depth: 58, execution: 60, flow: 64, clarity: 66, evidence: 54, style: 68 }, summary: 'ok', strengths: [], weaknesses: [] } }, 'IEEE conference');
  assert.match(report, /61 out of 100/);
  assert.match(report, /Reference 3/);
  assert.match(report, /Forge didn't change your paper/);
});

const PAPER = {
  outline: { title: 'Low-cost soil sensors for irrigation', contributions: ['A cheap sensor', 'A field trial'],
    sections: [{ name: 'Introduction' }, { name: 'Related Work' }, { name: 'Method' }, { name: 'Results' }, { name: 'Limitations' }, { name: 'Conclusion' }] },
  abstract: 'We build a low-cost soil sensor for irrigation. In a six-week trial it cut water use by 31% with the same yield.',
  sections: { Introduction: 'Farmers waste a lot of water every season [@a]. Sensors are costly for small farms today.', 'Related Work': 'Earlier work used costly probes in the field [@b].',
    Method: 'We use an ESP32 board and a capacitive probe. The board reads the soil every minute.', Results: 'Water use fell by 31% over six weeks. Yield stayed at 4.1 kg per plant.',
    Limitations: 'The trial was short and on one farm only.', Conclusion: 'A cheap sensor saves water on small farms. Next we will test more crops.' },
  refs: [{ key: 'a', title: 'Water use in farming', authors: ['Ana Lee', 'Bo Ng'], year: 2020, venue: 'Agri J' }, { key: 'b', title: 'Soil probes', authors: ['Chitra Roy'], year: 2019 }],
  figures: [{ id: 'fig1', kind: 'bar', section: 'Results', caption: 'Water used per week.', x_label: 'System', y_label: 'Litres', categories: ['Timer', 'Ours'], series: [{ name: 'Water', values: [100, 69] }] }]
};

test('from a finished paper: slides, a poster and viva questions, with a fallback from its own sentences', () => {
  const deck = PK.slidesFromPaper(PAPER);
  const slides = deck.split(/^\s*---\s*$/m);
  assert.ok(slides.length >= 6);
  assert.match(slides[0], /^# Low-cost soil sensors/);
  assert.ok(slides.some(s => /\| Timer \| 100 \|/.test(s)), 'the figure becomes a table the slides draw as a chart');
  assert.match(slides[slides.length - 1], /Questions\?/);
  assert.equal(PK.parsePoster('Just some text'), null);
  const poster = PK.parsePoster('TAKEAWAY: Cheap sensors save water.\n## Problem\n- Water is wasted\n## Approach\n- A cheap probe\n## Results\n- 31% less water\n- Same yield');
  assert.equal(poster.takeaway, 'Cheap sensors save water.');
  assert.deepEqual(poster.blocks.map(b => b.title), ['Problem', 'Approach', 'Results']);
  const tex = PK.posterLatex(PAPER, poster);
  assert.match(tex, /\\documentclass\[[^\]]*\]\{tikzposter\}/);
  assert.match(tex, /\\tikzposterlatexaffectionproofoff/);
  assert.match(tex, /\\begin\{tikzfigure\}/);
  assert.doesNotMatch(tex, /\\\\\s*\n\s*\[/, 'a line break followed by "[" reads as a spacing and stops LaTeX');
  assert.ok(PK.posterFromPaper(PAPER).blocks.length >= 4);
  const viva = PK.parseViva('{"questions":[' + Array.from({ length: 5 }, (_, i) => '{"q":"Question ' + i + '?","a":"We did it because of reason ' + i + '.","section":"Method"}').join(',') + ']}', PAPER);
  assert.equal(viva.cards.length, 5);
  assert.match(viva.cards[0].back, /\(Method\)$/);
  assert.equal(PK.parseViva('no json here', PAPER), null);
  const own = PK.vivaFromPaper(PAPER);
  assert.ok(own.cards.length >= 7 && own.cards.every(c => c.front && /\((Abstract|Introduction|Related Work|Method|Results|Limitations|Conclusion)\)$/.test(c.back)));
  assert.equal(PK.extraKind('Make slides for my talk'), 'slides');
  assert.equal(PK.extraKind('a poster for the conference'), 'poster');
  assert.equal(PK.extraKind('prepare me for my viva'), 'viva');
  assert.equal(PK.extraKind('make the method section shorter'), '');
});

test('reading files: Word headings, PDF headings by font size', () => {
  const xml = '<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>My Paper</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Introduction</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t xml:space="preserve">Buses are </w:t></w:r><w:r><w:t>slow &amp; late.</w:t></w:r></w:p>';
  assert.equal(docxText(xml), '# My Paper\n# Introduction\nBuses are slow & late.');
  const items = [{ str: 'Introduction', h: 14, y: 700, eol: true }, { str: 'Buses are slow in many cities,', h: 10, y: 680, eol: true }, { str: 'and late.', h: 10, y: 668, eol: true }];
  assert.equal(bodySize([items]), 10);
  assert.equal(pdfLines(items, 10), '# Introduction\nBuses are slow in many cities,\nand late.');
  assert.equal(kindOf('notes.PDF'), 'pdf');
  assert.equal(kindOf('draft.docx'), 'docx');
});

test('reference styles: IEEE numbers, APA and Harvard write (Author, Year) with 2020a and 2020b, in order of the list', () => {
  const refs = [{ key: 'w', title: 'Water use in farming', authors: ['Ana Lee', 'Bo Ng'], year: 2020, venue: 'Agri J', doi: '10.1/x' },
    { key: 'd', title: 'Drip systems at scale', authors: ['Ana Lee', 'Bo Ng'], year: 2020 }, { key: 'r', title: 'Soil probes', authors: ['Chitra Roy'], year: 2019 },
    { key: 'p', title: 'IoT for farms', authors: ['Lucía Pérez', 'Łukasz Nowak', 'Mei Tan'], year: 2021 }];
  const text = 'Water is wasted [@w; @r]. Drip helps [@d]. Nodes exist [@p].';
  const apa = PA.styleCites(text, refs, 'apa');
  assert.equal(apa.text, 'Water is wasted (Lee & Ng, 2020b; Roy, 2019). Drip helps (Lee & Ng, 2020a). Nodes exist (Pérez et al., 2021).');
  assert.deepEqual(apa.cited.map(r => r.key), ['d', 'w', 'p', 'r']);
  assert.equal(PA.styleRefLine(refs[0], 1, 'apa', '2020b'), 'Lee, A., & Ng, B. (2020b). Water use in farming. *Agri J*. https://doi.org/10.1/x');
  assert.match(PA.styleCites(text, refs, 'harvard').text, /\(Lee and Ng, 2020b; Roy, 2019\)/);
  assert.equal(PA.styleRefLine(refs[2], 1, 'harvard'), 'Roy, C. (2019) \'Soil probes\'.');
  assert.equal(PA.styleCites(text, refs, 'ieee').text, 'Water is wasted [1, 2]. Drip helps [3]. Nodes exist [4].');
  assert.equal(PA.styleRefLine(refs[3], 4, 'ieee'), '[4] L. Pérez, Ł. Nowak, and M. Tan, "IoT for farms," 2021.');
  assert.match(PA.toBibtex(refs, ''), /\{\\L\}ukasz Nowak/, 'BibTeX keeps the initial of a name starting with Ł');
  assert.match(PA.toBibtex(refs, ''), /P\{\\'e\}rez/);
});

test('a college project report: venue and style from the request, front matter, chapters and the style in LaTeX', () => {
  assert.equal(VN.detectVenue('Final year project report in IEEE format on irrigation'), 'report');
  assert.equal(VN.detectVenue('Write an IEEE paper from my final year project'), 'ieee-conf');
  assert.equal(VN.detectVenue('A NeurIPS paper from my thesis'), 'neurips');
  assert.equal(VN.detectStyle('with APA style references'), 'apa');
  assert.equal(VN.detectStyle('Harvard referencing'), 'harvard');
  assert.equal(VN.venueFor({ venue: 'report' }).style, 'ieee');
  assert.equal(VN.venueFor({ venue: 'article', style: 'harvard' }).style, 'harvard');
  assert.equal(VN.venueFor({ venue: 'article' }).style, undefined, 'a plain article keeps its own numbered style');
  assert.equal(VN.venueFor({ venue: 'ieee-conf', style: 'apa' }).style, undefined, 'conferences keep their own style');
  const P = Object.assign({}, PAPER, { venue: 'report', style: 'apa', keywords: ['IoT'], warnings: [] });
  const v = VN.venueFor(P);
  const md = PA.assemblePaper(Object.assign({}, P, { venue: v }));
  for (const part of ['## Certificate', '## Declaration', '## Acknowledgement', '## Abstract', '## Chapter 1: Introduction', '(Lee & Ng, 2020)', '## References']) assert.ok(md.includes(part), part);
  const tex = PA.toLatex(P, v);
  assert.match(tex, /\\documentclass\[12pt,a4paper,oneside\]\{report\}/);
  assert.match(tex, /\\chapter\{Introduction\}/);
  assert.match(tex, /\\chapter\*\{Certificate\}/);
  assert.match(tex, /\\bibliographystyle\{apalike\}/);
  assert.doesNotMatch(tex, /\\\\\s*\n\s*\[/, 'a line break followed by "[" reads as a spacing and stops LaTeX');
  assert.match(VN.readme(v, [], []), /certificate/);
  const article = PA.toLatex(Object.assign({}, P, { venue: 'article', style: null }), VN.venueFor({ venue: 'article' }));
  assert.match(article, /\\usepackage\[numbers\]\{natbib\}/);
  assert.match(article, /\\bibliographystyle\{plainnat\}/);
});
