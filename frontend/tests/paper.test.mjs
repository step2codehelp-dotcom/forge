import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as PA from '../src/engine/paper.js';

const ruiz = { title: 'A survey of retrieval', authors: ['Ana Ruiz', 'Sam Lee'], year: 2021, doi: '10.1/abc', venue: 'ACL', url: 'https://doi.org/10.1/abc', abstract: 'Retrieval helps.' };
const sato = { title: 'Dense passage retrieval', authors: ['Kenji Sato'], year: 2020, venue: 'arXiv', url: 'https://example.org/dpr' };
const nair = { title: 'The cost of retrieval', authors: ['Priya Nair', 'A B', 'C D'], year: 2022 };

test('outline: JSON in fences, numbered names, no Abstract, Introduction and Conclusion added', () => {
  const ol = PA.parseOutline('Here:\n```json\n{"title":"RAG for small models","kind":"survey","sections":[{"name":"2. Methods","goal":"g"},{"name":"Abstract"},{"name":"Results"},{"name":"Discussion"}],"queries":["retrieval augmented generation","small language models"]}\n```', 'an idea');
  assert.equal(ol.title, 'RAG for small models');
  assert.deepEqual(ol.sections.map(s => s.name), ['Introduction', 'Related Work', 'Methods', 'Evaluation Plan', 'Discussion', 'Conclusion']);
  assert.deepEqual(ol.queries, ['retrieval augmented generation', 'small language models']);
});

test('outline: no results in the notes means no results paper; a broken answer gives a standard outline', () => {
  assert.equal(PA.parseOutline('{"title":"T","kind":"empirical","sections":["Introduction","Method","Results","Conclusion"]}', 'idea only').kind, 'position');
  assert.equal(PA.parseOutline('{"title":"T","kind":"empirical","sections":["Introduction","Method","Results","Conclusion"]}', 'accuracy 91.2, recall 0.84, 1200 samples').kind, 'empirical');
  const d = PA.parseOutline('Sorry, I cannot', 'Graph neural networks for chemistry');
  assert.equal(d.fallback, true);
  assert.ok(d.sections.length >= 5 && d.queries.length === 1);
  assert.equal(PA.hasResults('in 2021 and 2022 we saw 3 things'), false);
});

test('references: merged without duplicates, with unique keys', () => {
  const refs = PA.mergeRefs([[ruiz, sato], [Object.assign({}, ruiz, { title: 'A Survey of Retrieval.' }), nair], [{ title: 'Other', authors: ['Ana Ruiz'], year: 2021 }]], 24);
  // The best result of each search first (round-robin), so every search is represented.
  assert.deepEqual(refs.map(r => r.key), ['ruiz2021survey', 'ruiz2021other', 'sato2020dense', 'nair2022cost']);
  assert.equal(PA.refKey({ title: 'Über Graphen', authors: ['José Müller'], year: 2019 }, new Set()), 'muller2019uber');
  const used = new Set(['lee2020graphs']);
  assert.equal(PA.refKey({ title: 'Graphs', authors: ['Sam Lee'], year: 2020 }, used), 'lee2020graphsb');
  assert.equal(PA.refKey({ title: 'A', authors: ['Sam Lee'], year: 2020 }, new Set()), 'lee2020paper');
  assert.match(PA.refsBlock([]), /Do not cite anything/);
});

test('citations: unknown keys are removed and counted', () => {
  const refs = PA.mergeRefs([[ruiz, sato]], 24);
  const c = PA.cleanCites('As shown [@ruiz2021survey; @fake2020x], and [@nope] too.', refs);
  assert.equal(c.text, 'As shown [@ruiz2021survey], and too.');
  assert.deepEqual(c.unknown, ['fake2020x', 'nope']);
  assert.deepEqual(PA.citedKeys('a [@x; @y] b [@x]'), ['x', 'y']);
});

test('checks: numbers not in the notes, hype words and thin related work', () => {
  const refs = PA.mergeRefs([[ruiz, sato, nair, { title: 'Four', authors: ['D E'], year: 2018 }]], 24);
  const sections = { Introduction: '## Introduction\n\nWe reach 93.4% accuracy, a groundbreaking result, in 2021.', 'Related Work': '## Related Work\n\nSee [@ruiz2021survey]. Accuracy was 91.2.' };
  const f = PA.integrityFindings(sections, { notes: 'our accuracy was 91.2 on the test set', refs: refs });
  assert.ok(f.some(x => x.section === 'Introduction' && x.problem.includes('93.4%')));
  assert.ok(!f.some(x => x.problem.includes('91.2')));
  assert.ok(f.some(x => x.section === 'Introduction' && /groundbreaking/.test(x.problem)));
  assert.ok(f.some(x => x.section === 'Related Work' && /Only 1 of 4/.test(x.problem)));
});

test('review: scores out of 10 or 100, weighted score, bands and the keep rule', () => {
  const names = ['Introduction', 'Related Work'];
  const r = PA.parseReview('{"scores":{"depth":6,"execution":{"score":60},"flow":70,"clarity":70,"evidence":50,"style":80},"weaknesses":[{"section":"2. Related Work","problem":"thin"},"vague"]}', names);
  assert.equal(r.scores.depth, 60);
  assert.equal(r.score, 63);
  assert.equal(PA.band(r.score), 'Major revision');
  assert.equal(r.weaknesses[0].section, 'Related Work');
  assert.deepEqual(PA.sectionsToRevise(r.weaknesses, names), ['Related Work']);
  assert.equal(PA.parseReview('no json', names), null);
  const a = { score: 70, scores: { depth: 70, execution: 70, flow: 70, clarity: 70, evidence: 70, style: 70 } };
  assert.equal(PA.keepRevision(a, Object.assign({}, a, { score: 71 })), true);
  assert.equal(PA.keepRevision(a, Object.assign({}, a, { score: 69 })), false);
  assert.equal(PA.keepRevision(a, { score: 70, scores: Object.assign({}, a.scores, { depth: 60, flow: 80 }) }), true);
  assert.equal(PA.keepRevision(a, { score: 70, scores: Object.assign({}, a.scores, { depth: 60 }) }), false);
});

test('sections: the heading is kept, extra reference lists are dropped', () => {
  assert.equal(PA.sectionFrom('Sure, here it is.\n\n## Results\nText [@a].\n\n## References\n1. x', 'Results'), '## Results\n\nText [@a].');
  assert.equal(PA.sectionFrom('Plain text without a heading.', 'Method'), '## Method\n\nPlain text without a heading.');
  assert.match(PA.sectionPrompt({ outline: PA.parseOutline('', 'Topic'), index: 0, refs: [], notes: 'n', words: 400 }), /Write section 1 of 6: "Introduction"/);
});

test('the paper: numbered citations in order of use and a reference list', () => {
  const refs = PA.mergeRefs([[ruiz, sato, nair]], 24);
  const p = { outline: { title: 'T', sections: [{ name: 'Introduction' }, { name: 'Related Work' }] }, abstract: 'We study it.', refs: refs,
    sections: { Introduction: '## Introduction\n\nIt helps [@sato2020dense].', 'Related Work': '## Related Work\n\nSee [@ruiz2021survey; @sato2020dense].' } };
  const text = PA.assemblePaper(p);
  assert.match(text, /^# T\n\n## Abstract\n\nWe study it\.\n\n## 1\. Introduction\n\nIt helps \[1\]\./);
  assert.match(text, /See \[1, 2\]\./);
  assert.match(text, /## References\n\n1\. Kenji Sato \(2020\)\. Dense passage retrieval\. \*arXiv\*\. https:\/\/example\.org\/dpr\n2\. Ana Ruiz, Sam Lee \(2021\)/);
  const order = PA.refsInOrder(p);
  assert.deepEqual(order.cited.map(r => r.key), ['sato2020dense', 'ruiz2021survey']);
  assert.deepEqual(order.rest.map(r => r.key), ['nair2022cost']);
});

test('LaTeX and BibTeX for Overleaf', () => {
  const refs = PA.mergeRefs([[ruiz, sato]], 24);
  const p = { outline: { title: 'Costs & benefits_of RAG', sections: [{ name: 'Introduction' }] }, abstract: 'We cut 50% of cost.', refs: refs,
    sections: { Introduction: '## Introduction\n\nIt is **cheap** [@ruiz2021survey; @sato2020dense].\n\n### Scope\n\n- one\n- two\n\n| A | B |\n|---|---|\n| 1 | 2 |' } };
  const tex = PA.toLatex(p);
  assert.match(tex, /\\title\{Costs \\& benefits\\_of RAG\}/);
  assert.match(tex, /We cut 50\\% of cost\./);
  assert.match(tex, /It is \\textbf\{cheap\} \\citep\{ruiz2021survey,sato2020dense\}\./);
  assert.match(tex, /\\subsection\{Scope\}\n\n?\\begin\{itemize\}\n  \\item one\n  \\item two\n\\end\{itemize\}/);
  assert.match(tex, /\\toprule\nA & B \\\\\n\\midrule\n1 & 2 \\\\/);
  assert.match(tex, /\\bibliography\{refs\}/);
  const bib = PA.toBibtex(refs, 'only [@sato2020dense]');
  assert.match(bib, /^@article\{sato2020dense,/);
  assert.ok(!bib.includes('ruiz2021survey'));
  assert.match(PA.toBibtex(refs, ''), /@inproceedings\{ruiz2021survey,[\s\S]*booktitle = \{ACL\}[\s\S]*doi = \{10\.1\/abc\}/);
});

test('edits: the sections the author asks about', () => {
  const names = ['Introduction', 'Related Work', 'Conclusion'];
  assert.deepEqual(PA.parseEditPlan('{"sections":["Conclusion"]}', names, 'shorter end').sections, ['Conclusion']);
  assert.deepEqual(PA.parseEditPlan('nope', names, 'make the related work longer').sections, ['Related Work']);
  assert.equal(PA.parseEditPlan('nope', names, 'rewrite the abstract').abstract, true);
});

test('the page estimate can count the whole PDF, and learns from real ones', () => {
  const words = n => Array.from({ length: n }, (_, i) => 'word' + i).join(' ');
  const p = {
    outline: { sections: [{ name: 'Introduction' }, { name: 'Method' }, { name: 'Appendix', extra: true }] },
    sections: { Introduction: words(600) + ' [@a] [@b]', Method: words(600) + ' [@c]', Appendix: words(600) },
    abstract: words(150), figures: [], refs: ['a', 'b', 'c'].map(k => ({ key: k, title: 'T ' + k, authors: ['X'], year: 2024 }))
  };
  const venue = { wpp: 600, columns: 1 };
  const main = PA.pageEstimate(p, venue);
  assert.equal(main, Math.round((0.45 + 1350 / 600) * 10) / 10, 'the main text only, as page limits count it');
  const total = PA.pageEstimate(p, venue, { total: true });
  assert.ok(total > main + 1, 'the whole PDF adds the appendix and the references');
  assert.equal(PA.pageEstimate(p, venue, { ratio: 1.2 }), Math.round(main * 1.2 * 10) / 10, 'real PDFs of this venue correct it');
  assert.equal(PA.pageEstimate(p, venue, { ratio: 9 }), Math.round(main * 1.5 * 10) / 10, 'within reason');
});

test('phrases repeated across the paper are found and sent to revision, but the paper\'s own names are not', () => {
  // As the test model writes it: the same two sentences in every section.
  const filler = 'Earlier work set out the main ideas [@a], and later studies refined them [@b].\n\nTwo lines of work stand out. The first favours simple methods that are cheap to run [@c]; the second trades cost for accuracy [@d].';
  const names = ['Introduction', 'Related Work', 'Method', 'Results', 'Discussion', 'Conclusion'];
  const sections = Object.fromEntries(names.map(n => [n, '## ' + n + '\n\nThis section covers ' + n.toLowerCase() + '. ' + filler]));
  const o = { outline: { title: 'Graph pooling for molecular property prediction', question: 'Does pooling help?', contributions: [] }, notes: '', refs: [] };
  const rep = PA.repeatedPhrases(sections, o);
  assert.ok(rep.length >= 2 && rep.length <= 4, JSON.stringify(rep));
  assert.ok(rep.some(r => /^two lines of work stand out the first favours simple/.test(r.phrase)), JSON.stringify(rep));
  assert.ok(rep.every(r => r.sections.length === 6));
  const found = PA.integrityFindings(sections, o).filter(f => /^Phrases repeated/.test(f.problem));
  assert.deepEqual(found.map(f => f.section), names.slice(1), 'reworded everywhere but where it first appears');

  // A real paper names its method and data in many sections; that is not repetition.
  const real = {
    Introduction: '## Introduction\n\nMolecular property prediction needs graph-level summaries, and graph pooling decides how atoms are merged into them. We study GraphPool, a learned pooling layer, on the ZINC and QM9 benchmarks and ask whether it beats simple mean pooling.',
    Method: '## Method\n\nGraphPool scores every atom with a small network and keeps the highest-scoring half at each level. We train GraphPool with Adam for 200 epochs on ZINC and QM9, using the splits of the original benchmarks.',
    Results: '## Results\n\nOn ZINC, GraphPool lowers the mean absolute error from 0.42 to 0.31 against mean pooling. On QM9 the gain is smaller, and for two of twelve targets mean pooling is slightly better than GraphPool.',
    Discussion: '## Discussion\n\nThe gains of GraphPool are largest for properties that depend on rings and functional groups on ZINC and QM9, which suggests that learned pooling keeps substructures that averaging washes out.'
  };
  const o2 = { outline: { title: 'GraphPool: learned graph pooling for molecular property prediction', question: 'Does learned pooling beat mean pooling on ZINC and QM9?', contributions: [] }, notes: '', refs: [] };
  assert.deepEqual(PA.repeatedPhrases(real, o2), []);
  assert.deepEqual(PA.integrityFindings(real, o2).filter(f => /^Phrases repeated/.test(f.problem)), []);
});

test('section writers are told to say each thing once', () => {
  assert.match(PA.sectionSystem({}), /Say each thing once/);
  assert.match(PA.reviseSystem({}), /Say each thing once/);
});
