// Paper mode's PaperOrchestra parts: figures, the integrity gate, venues and LaTeX in each venue's format.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as PA from '../src/engine/paper.js';
import * as FG from '../src/engine/figures.js';
import * as IG from '../src/engine/integrity.js';
import * as VN from '../src/engine/venues.js';

const outline = { title: 'Graph pooling & molecules', kind: 'empirical', sections: [{ name: 'Introduction' }, { name: 'Method' }, { name: 'Results' }, { name: 'Conclusion' }] };
const notes = 'AUC 0.91 for ours, 0.84 for GCN, 0.79 for MLP. Recall 0.84, 0.77, 0.70. We use Adam. Epochs 10 20 30 40, loss 0.62 0.41 0.33 0.29.';
const plan = figs => JSON.stringify({ figures: figs });

test('figures: only values from the notes, numbered in section order', () => {
  const r = FG.parseFigures(plan([
    { kind: 'bar', section: 'Results', caption: 'Figure 3: AUC and recall.', categories: ['Ours', 'GCN', 'MLP'], series: [{ name: 'AUC', values: [0.91, 0.84, 0.79] }, { name: 'Recall', values: [0.84, 0.77, 0.7] }] },
    { kind: 'line', section: 'Results', caption: 'Training loss.', x: [10, 20, 30, 40], series: [{ name: 'Loss', values: [0.62, 0.41, 0.33, 0.29] }] },
    { kind: 'flow', section: 'method', caption: 'Overview.', steps: ['Graph', 'Message passing', 'Readout'] },
    { kind: 'bar', section: 'Results', caption: 'Invented.', categories: ['a', 'b'], series: [{ name: 'x', values: [0.5, 0.99] }] },
    { kind: 'pie', section: 'Results', caption: 'A pie.' }
  ]), { outline, notes });
  assert.deepEqual(r.figures.map(f => f.id + ' ' + f.kind + ' ' + f.section), ['fig1 flow Method', 'fig2 bar Results', 'fig3 line Results']);
  assert.equal(r.figures[1].caption, 'AUC and recall.');          // the model's own "Figure 3:" is removed
  assert.match(r.dropped.find(d => d.caption === 'Invented.').why, /0\.5, 0\.99/);
  assert.ok(r.dropped.some(d => /not a bar chart/.test(d.why)));
  assert.deepEqual(FG.parseFigures('not json', { outline, notes }).figures, []);
});

test('figures: SVG with labels, LaTeX with pgfplots and a label', () => {
  const [bar] = FG.parseFigures(plan([{ kind: 'bar', section: 'Results', caption: 'AUC.', categories: ['Ours', 'GCN'], series: [{ name: 'AUC', values: [0.91, 0.84] }] }]), { outline, notes }).figures;
  const svg = FG.figureSVG(bar);
  assert.match(svg, /^<svg[^>]+viewBox="0 0 640 340"/);
  assert.match(svg, />0\.91</);                                    // a printed value on every bar
  assert.ok(svg.includes('#257de0'));
  assert.match(FG.figureDataUrl(bar), /^data:image\/svg\+xml;base64,/);
  const tex = FG.figureTex(bar, 'AUC.', { description: 'AUC.' });
  assert.match(tex, /\\begin\{figure\}\[t\][\s\S]*\\addplot\[fill=fseries1, draw=none\] coordinates \{\(1,0\.91\) \(2,0\.84\)\}[\s\S]*\\Description\{AUC\.\}\n\\caption\{AUC\.\}\n\\label\{fig:fig1\}/);
  assert.match(FG.figurePreamble(), /\\definecolor\{fseries1\}\{HTML\}\{257DE0\}/);
});

test('figures go at their [[figN]] line, or at the end of their section', () => {
  const figs = [{ id: 'fig1', section: 'Method', caption: 'A' }, { id: 'fig2', section: 'Results', caption: 'B' }];
  const r = f => '<' + f.id + '>';
  assert.equal(PA.placeFigures('One.\n\n[[fig1]]\n\nTwo.', 'Method', figs, r), 'One.\n\n<fig1>\n\nTwo.');
  assert.equal(PA.placeFigures('Only text.', 'Results', figs, r), 'Only text.\n\n<fig2>');
  assert.equal(PA.placeFigures('x\n[[fig9]]\ny', 'Method', figs, r), 'x\n\ny\n\n<fig1>');   // an unknown token goes
  // A marker inside a sentence (as a live model wrote it) goes after that paragraph, never shown as text.
  assert.equal(PA.placeFigures('Figure 2 shows the scores. [[fig2]]\n\nNext.', 'Results', figs, r), 'Figure 2 shows the scores.\n\n<fig2>\n\nNext.');
  assert.equal(PA.placeFigures('As shown ([[fig1]]), it works.', 'Method', figs, r), 'As shown, it works.\n\n<fig1>');
});

test('integrity gate: the failure modes', () => {
  const p = {
    notes: 'AUC 0.91, recall 0.84 on 1200 compounds. We use Adam.', refs: [{ key: 'ruiz2021rag', abstract: 'Retrieval improves accuracy by 12.5 points.' }],
    sections: {
      Method: '## Method\n\nWe train with SGD and a learning rate of 0.001. Our pooling is essential to the results.',
      Results: '## Results\n\nOur model reaches 0.91 AUC and 0.95 precision on 1,200 compounds. Prior work gained 12.5 points [@ruiz2021rag] and 30.1% [@ruiz2021rag]. ' +
        'Surprisingly, it works. Write to me at a@b.com.\n\n| Model | AUC |\n|---|---|\n| Ours | 0.91 |\n| GCN | 0.88 |'
    },
    abstract: 'We study graphs with GPT-4 in 2024.', figures: [{ section: 'Results' }], venue: { anonymous: true }
  };
  const f = IG.gateFindings(p), has = (mode, level, re) => f.some(x => x.mode === mode && x.level === level && re.test(x.problem));
  assert.ok(has(6, 'confirmed', /optimizer SGD/));
  assert.ok(has(6, 'suspected', /learning rate/));
  assert.ok(has(4, 'confirmed', /essential/));
  assert.ok(has(3, 'confirmed', /^0\.95 /));
  assert.ok(has(3, 'confirmed', /^0\.88 /));                       // a table row
  assert.ok(has(2, 'confirmed', /30\.1% is credited to \[@ruiz2021rag\]/));
  assert.ok(!f.some(x => /12\.5|1200|1,200|0\.91|2024/.test(x.problem)));   // in the notes or the cited abstract; a year
  assert.ok(has(5, 'confirmed', /surprising/i));
  assert.ok(has(8, 'confirmed', /email address/));
  assert.ok(has(7, 'suspected', /main result/));
  assert.ok(has(9, 'suspected', /Figure 1 is never referred to/));
  assert.deepEqual(IG.claimNumbers('A rate of 0.001. Then 3.5x faster, v1.2.3, GPT-3.5, Table 3.1 and 45%.'), ['0.001', '45%']);
  const r = IG.removeFlagged(p, f);
  assert.ok(!/SGD|0\.95|30\.1%|Surprisingly|a@b\.com|\| GCN/.test(r.sections.Results + r.sections.Method));
  assert.match(r.sections.Results, /\| Ours \| 0\.91 \|/);
  assert.match(IG.texWarnings(f.slice(0, 1))[0], /^% WARNING: Potential failure mode 6 \(Method detail not in your notes\) in Method: .* Verify before submission\.$/);
  // The author's own number credited to a cited paper (as a live paper did), but not when the sentence says "our".
  const own = IG.gateFindings({ notes: 'GCN 0.84, ours 0.91.', refs: [{ key: 'wu2018molnet', abstract: 'A benchmark of molecular datasets.' }],
    sections: { 'Related Work': 'Reported baselines show that a GCN attains 0.84 [@wu2018molnet].', Results: 'In our runs GCN [@wu2018molnet] reaches 0.84.' } });
  assert.deepEqual(own.map(x => [x.mode, x.section]), [[2, 'Related Work']]);
  assert.match(own[0].problem, /0\.84 is from your own results, but this sentence credits it to \[@wu2018molnet\]/);
  // From a live paper: it mentioned "the author's notes", and wrote a number in words to dodge the check.
  const leak = IG.gateFindings({ notes: 'AdamW, learning rate 3e-5, inputs up to 16,384 tokens.', refs: [], sections: {
    Method: 'Training follows the protocol described in the author’s notes. We use AdamW at a learning rate of three times ten to the power minus five.',
    Setup: 'Inputs reach sixteen thousand three hundred eighty-four tokens. We train for ten epochs. The notes we keep in a log are short.' } });
  assert.deepEqual(IG.confirmed(leak).map(x => [x.mode, x.section]), [[10, 'Method'], [3, 'Method'], [3, 'Setup']]);   // "ten epochs" and "notes we keep" are fine
  assert.match(leak[1].problem, /written in words \("ten to the power"\)/);
  assert.equal(IG.MODES[10], 'Mentions the notes it was written from');
});

test('LaTeX that compiles: Unicode from models, and placeholders after a line break', () => {
  // Overleaf's errors on a live paper: "Unicode character U+202F" and "Illegal unit of measure" from "\\ [email]".
  assert.equal(PA.texEscape('ROC‑AUC 0.91 % — “best” × 3, α ≤ 0.5 café \u{1F680}'),
    'ROC-AUC 0.91\\,\\% --- ``best\'\' \\ensuremath{\\times} 3, \\ensuremath{\\alpha} \\ensuremath{\\leq} 0.5 café ');
  const p = { outline: { title: 'T x', kind: 'empirical', sections: [{ name: 'Results' }] }, sections: { Results: '## Results\n\nWe reach 0.91 ± 0.02.' },
    refs: [{ key: 'a2020b', title: 'A “paper”', authors: ['Jörg Ö', 'Li — Wei'], year: 2020, abstract: '' }], abstract: 'Abs.', figures: [] };
  for (const id of VN.VENUE_ORDER) {
    const tex = PA.toLatex(p, VN.venueOf(id));
    assert.ok(!/[ -⁯ ±]/.test(tex), id + ' has a character pdfLaTeX cannot print');
    assert.ok(!/\\\\\s*\[/.test(tex), id + ' has a bracket right after a line break');
  }
  assert.ok(!/[ -⁯]/.test(PA.toBibtex(p.refs)));
});

test('safe revision: no new unsupported claims or limitations', () => {
  const p = { notes: 'Accuracy 0.91.', refs: [], venue: {} };
  assert.equal(IG.revisionProblem(p, 'Results', 'We reach 0.91.', 'We reach 0.91, and the dropout was 0.37.'), 'it added numbers or claims that aren\'t in your notes');
  assert.match(IG.revisionProblem(p, 'Results', 'We reach 0.91.', 'We reach 0.91. A limitation is speed.'), /limitations/);
  assert.equal(IG.revisionProblem(p, 'Limitations', 'Small data.', 'Small data. Another limitation is speed.'), '');
  assert.equal(IG.revisionProblem(p, 'Results', 'We reach 0.91.', 'Our model reaches 0.91 accuracy.'), '');
});

test('venues: detection, page limits and the cutoff', () => {
  assert.equal(VN.detectVenue('Write it for NeurIPS 2026'), 'neurips');
  assert.equal(VN.detectVenue('an IEEE Transactions paper'), 'ieee-journal');
  assert.equal(VN.detectVenue('IEEE conference format'), 'ieee-conf');
  assert.equal(VN.detectVenue('Springer LNCS proceedings'), 'lncs');
  assert.equal(VN.detectVenue('a Springer journal'), 'springer-nature');
  assert.equal(VN.detectVenue('submit to EMNLP'), 'acl');
  assert.equal(VN.detectVenue('Elsevier, Pattern Recognition'), 'elsevier');
  assert.equal(VN.detectVenue('a survey of graph learning'), null);
  assert.equal(VN.pickVenue('acm', 'for NeurIPS'), 'acm');          // the picker wins
  assert.equal(VN.pickVenue('auto', 'for NeurIPS'), 'neurips');
  assert.equal(VN.pagesFrom('a 6-page IEEE paper'), 6);
  assert.equal(VN.venueFor({ venue: 'ieee-conf', pages: 6 }).pages, 6);
  assert.equal(PA.cutoffYear('Only cite papers published before 2024.'), 2023);
  assert.equal(PA.cutoffYear('literature up to 2022'), 2022);
  assert.equal(PA.cutoffYear('we trained for 2024 steps'), null);
  const o = PA.withVenueSections({ sections: [{ name: 'Introduction' }, { name: 'Conclusion' }] }, VN.venueOf('acl'));
  assert.deepEqual(o.sections.map(s => s.name + (s.extra ? '*' : '')), ['Introduction', 'Conclusion', 'Limitations*']);
  assert.ok(VN.readme(VN.venueOf('neurips'), []).includes('Formatting_Instructions_For_NeurIPS_2026.zip'));
  // Free copies of the cited papers: listed with their number in the paper, linked not copied.
  const free = VN.readme(VN.venueOf('ieee-conf'), [], [{ n: 2, title: 'DiffPool', year: 2018, pdf: 'https://arxiv.org/pdf/1806.08804' }]);
  assert.match(free, /## Free copies of the cited papers\n\n.*links to them; it doesn't copy them\.\n- \[2\] DiffPool \(2018\): https:\/\/arxiv\.org\/pdf\/1806\.08804\n/);
  assert.ok(!VN.readme(VN.venueOf('ieee-conf'), [], []).includes('Free copies'));
});

test('abstract: keywords, highlights and the word limit', () => {
  const a = PA.parseAbstract('We study X. It works.\n\nKeywords: graph learning; molecules; GNN.\nHighlights:\n- A new pooling\n- Better AUC\n', { highlights: true, keywords: { max: 6 } });
  assert.deepEqual(a, { abstract: 'We study X. It works.', keywords: ['graph learning', 'molecules', 'GNN'], highlights: ['A new pooling', 'Better AUC'] });
  assert.equal(PA.fitAbstract('One two three. Four five six. Seven eight nine. Ten eleven.', 7), 'One two three. Four five six.');
  const acl = PA.abstractPrompt({ outline: { title: 'T', kind: 'survey', question: 'Q', contributions: [], sections: [] }, sections: {}, notes: '', venue: VN.venueOf('acl') });
  assert.ok(acl.includes('140 to 200 words') && !acl.includes('Keywords'));       // ACL: at most 200 words, no keywords
  assert.deepEqual(PA.parseAbstract('Text.\nKeywords: a; b', VN.venueOf('acl')).keywords, []);
  assert.ok(PA.plateau([{ score: 60, kept: true }, { score: 60.5, kept: true }, { score: 61, kept: true }]));
  assert.ok(!PA.plateau([{ score: 60, kept: true }, { score: 65, kept: true }, { score: 65.5, kept: true }]));
});

test('LaTeX in each venue\'s format', () => {
  const figs = FG.parseFigures(plan([{ kind: 'bar', section: 'Results', caption: 'AUC.', categories: ['Ours', 'GCN'], series: [{ name: 'AUC', values: [0.91, 0.84] }] }]), { outline, notes }).figures;
  const p = { outline: Object.assign({}, outline, { sections: outline.sections.concat([{ name: 'Limitations', extra: true }]) }), abstract: 'We pool graphs.', keywords: ['graphs', 'pooling'], highlights: ['Pooling helps'],
    figures: figs, warnings: ['% WARNING: check this'], refs: [],
    sections: { Introduction: 'Intro [@ruiz2021rag; @sato2020].', Method: 'Method.', Results: 'As Figure 1 shows, AUC is 0.91.', Conclusion: 'End.', Limitations: 'Small data.' } };
  const tex = id => PA.toLatex(p, VN.venueOf(id));
  for (const id of VN.VENUE_ORDER) {
    const t = tex(id);
    assert.ok(t.startsWith('% WARNING: check this\n'), id);
    assert.ok(t.includes('Figure~\\ref{fig:fig1}') && t.includes('\\label{fig:fig1}') && t.trim().endsWith('\\end{document}'), id);
    assert.ok(t.includes(id === 'report' ? '\\chapter*{Limitations}' : '\\section*{Limitations}'), id);   // a report's sections are chapters
    const opens = (t.match(/(?<!\\)\{/g) || []).length, closes = (t.match(/(?<!\\)\}/g) || []).length;
    assert.equal(opens, closes, id + ': braces');
  }
  assert.match(tex('ieee-conf'), /\\documentclass\[conference\]\{IEEEtran\}[\s\S]*\\begin\{IEEEkeywords\}\ngraphs, pooling\n[\s\S]*\\cite\{ruiz2021rag,sato2020\}[\s\S]*\\section\*\{Acknowledgment\}[\s\S]*\\bibliographystyle\{IEEEtran\}/);
  assert.match(tex('lncs'), /\\documentclass\[runningheads\]\{llncs\}[\s\S]*\\keywords\{graphs \\and pooling\}\n\\end\{abstract\}[\s\S]*\\subsubsection\{\\discintname\}[\s\S]*\\bibliographystyle\{splncs04\}/);
  assert.match(tex('acm'), /\\documentclass\[sigconf,review,anonymous\]\{acmart\}[\s\S]*\\end\{abstract\}[\s\S]*\\keywords\{graphs, pooling\}\n\n\\maketitle[\s\S]*\\Description\{AUC\.\}[\s\S]*\\bibliographystyle\{ACM-Reference-Format\}/);
  assert.match(tex('elsevier'), /\\begin\{frontmatter\}[\s\S]*\\begin\{highlights\}\n\\item Pooling helps[\s\S]*graphs \\sep pooling[\s\S]*\\section\*\{Declaration of generative AI and AI-assisted technologies in the manuscript preparation process\}[\s\S]*\\bibliographystyle\{elsarticle-num\}/);
  assert.match(tex('neurips'), /\\IfFileExists\{neurips_2026\.sty\}\{\\usepackage\{neurips_2026\}\}[\s\S]*\\citep\{ruiz2021rag,sato2020\}[\s\S]*\\IfFileExists\{checklist\.tex\}/);
  assert.match(tex('icml'), /\\icmlkeywords\{graphs, pooling\}[\s\S]*\\section\*\{AI Disclosure Statement\}[\s\S]*\\IfFileExists\{icml2027\.bst\}/);
  assert.match(tex('iclr'), /\\usepackage\{iclr2027_conference,times\}[\s\S]*\\section\*\{AI Use Statement\}/);
  assert.match(tex('acl'), /\\usepackage\[review\]\{acl\}[\s\S]*\\IfFileExists\{acl\.sty\}\{\}\{\\bibliographystyle\{plainnat\}\}/);
  assert.match(tex('springer-nature'), /\\documentclass\[pdflatex,sn-mathphys-num\]\{sn-jnl\}[\s\S]*\\abstract\{We pool graphs\.\}[\s\S]*\\keywords\{graphs, pooling\}\n\n\\maketitle[\s\S]*\\item AI Use Declaration:/);
});

test('the preview PDF: exact venues, the Springer Nature stand-in, and older llncs', () => {
  const exact = VN.VENUE_ORDER.filter(id => VN.previewFiles(VN.venueOf(id)).exact);
  assert.deepEqual(exact.sort(), ['acm', 'article', 'arxiv', 'elsevier', 'ieee-conf', 'ieee-journal', 'lncs', 'report'].sort());
  VN.VENUE_ORDER.filter(id => id !== 'springer-nature').forEach(id => assert.deepEqual(VN.previewFiles(VN.venueOf(id)).files, {}, id));
  const sn = VN.previewFiles(VN.venueOf('springer-nature'));
  assert.deepEqual(Object.keys(sn.files), ['sn-jnl.cls']);
  const cls = sn.files['sn-jnl.cls'];
  assert.match(cls, /NOT Springer Nature's class/);
  assert.match(cls, /\\ProvidesClass\{sn-jnl\}/);
  // Every sn-jnl command paper.tex uses is defined by the stand-in.
  const paper = { outline: PA.withVenueSections(outline, VN.venueOf('springer-nature')), sections: { Introduction: '## Introduction\n\nHi.' }, refs: [], figures: [], abstract: 'A.', keywords: ['a', 'b', 'c', 'd'] };
  const tex = PA.toLatex(paper, VN.venueOf('springer-nature'));
  ['fnm', 'sur', 'email', 'affil', 'orgdiv', 'orgname', 'orgaddress', 'city', 'country', 'abstract', 'keywords', 'backmatter'].forEach(c => {
    assert.ok(tex.includes('\\' + c), 'paper.tex uses \\' + c);
    assert.match(cls, new RegExp('\\\\(?:new|renew)command\\\\' + c + '\\b'), 'stand-in defines \\' + c);
  });
  assert.match(VN.readme(VN.venueOf('springer-nature'), [], []), /it needs sn-jnl\.cls to compile/);
  const lncs = PA.toLatex(Object.assign({}, paper, { outline: PA.withVenueSections(outline, VN.venueOf('lncs')) }), VN.venueOf('lncs'));
  assert.ok(lncs.indexOf('\\ifdefined\\credits\\else\\newenvironment{credits}') < lncs.indexOf('\\begin{document}'));
  assert.match(lncs, /\\providecommand\{\\discintname\}/);
});
