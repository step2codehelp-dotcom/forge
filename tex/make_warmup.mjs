// Writes warmup/<venue>/paper.tex and refs.bib: a short paper in every venue's format, made by the app's
// own LaTeX code, so build.sh can fill Tectonic's package cache. Run after changing venues.js or paper.js:
//   node tex/make_warmup.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const engine = f => import(pathToFileURL(path.join(here, '..', 'frontend', 'src', 'engine', f)).href);
const PA = await engine('paper.js'), VN = await engine('venues.js'), PK = await engine('paperkit.js');

const figures = [
  { id: 'fig1', kind: 'flow', section: 'Method', caption: 'The method, step by step.', steps: ['Read the input', 'Encode it', 'Pool the parts', 'Predict'] },
  { id: 'fig2', kind: 'bar', section: 'Results', caption: 'Accuracy of each model.', x_label: 'Model', y_label: 'Accuracy',
    categories: ['Ours', 'Baseline A', 'Baseline B'], series: [{ name: 'Accuracy', values: [91.2, 88.7, 87.9] }] },
  { id: 'fig3', kind: 'line', section: 'Results', caption: 'Accuracy by input length.', x_label: 'Input tokens', y_label: 'Accuracy',
    x: [1024, 4096, 16384], series: [{ name: 'Ours', values: [86.1, 89.4, 91.2] }, { name: 'Baseline A', values: [85.0, 87.2, 88.7] }] }
];
const refs = [
  { key: 'smith2020first', title: 'A First Study of Long Inputs', authors: ['Ana Smith', 'Bo Chen'], year: 2020, venue: 'Journal of Examples', abstract: 'x' },
  { key: 'perez2021second', title: 'A Second Study', authors: ['Lucía Pérez', 'Łukasz Nowak'], year: 2021, venue: 'Proceedings of Examples', abstract: 'x' }
];
const sections = {
  Introduction: '## Introduction\n\nLong inputs are hard [@smith2020first; @perez2021second].\n\n- First, a **new** module.\n- Second, an *evaluation*.',
  'Related Work': '## Related Work\n\n### Earlier work\n\nEarlier studies [@smith2020first] reduce the cost from O(n²) to O(n) at ≤ 5% loss (α = 0.1).',
  Method: '## Method\n\nWe train with AdamW at a learning rate of 3e-5 for 10 epochs, with `batch_size` 16 and $x_i$.\n\n[[fig1]]',
  Results: '## Results\n\nOur model reaches 91.2, as Figure 2 shows. [[fig2]]\n\n| Model | Accuracy | Memory (GB) |\n|---|---|---|\n| Ours | 91.2 | 12 |\n| Baseline A | 88.7 | 14 |\n\n[[fig3]]',
  Conclusion: '## Conclusion\n\nThe method works on long inputs.'
};
// Every venue in its own reference style, the other styles of the formats that leave it to the author, and the poster.
const jobs = VN.VENUE_ORDER.map(id => ({ dir: id, id: id, style: null }))
  .concat([{ dir: 'article-apa', id: 'article', style: 'apa' }, { dir: 'article-harvard', id: 'article', style: 'harvard' }]);
for (const { dir: name, id, style } of jobs) {
  const v = VN.venueFor({ venue: id, style: style });
  const outline = PA.withVenueSections({ title: 'A Warm-up Paper for ' + v.name, kind: 'empirical', sections: Object.keys(sections).map(name => ({ name })) }, v);
  const secs = Object.assign({}, sections);
  outline.sections.filter(s => s.extra).forEach(s => { secs[s.name] = '## ' + s.name + '\n\nA paragraph the venue asks for.'; });
  const paper = { outline, sections: secs, refs, figures, venue: id, style: style, warnings: [], abstract: 'A short paper used to load the LaTeX packages.',
    keywords: ['warm-up', 'example', 'latex'], highlights: v.highlights ? ['One highlight', 'Another highlight', 'A third highlight'] : [] };
  const dir = path.join(here, 'warmup', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'paper.tex'), PA.toLatex(paper, v));
  fs.writeFileSync(path.join(dir, 'refs.bib'), PA.toBibtex(refs, outline.sections.map(s => secs[s.name]).join('\n')));
  // The stand-in for an official class Forge can't include (Springer Nature's), as the app sends it.
  for (const [name, text] of Object.entries(VN.previewFiles(v).files)) fs.writeFileSync(path.join(dir, name), text);
}
// The A0 poster made from a paper (tikzposter); build.sh compiles paper.tex in each folder.
{
  const outline = { title: 'A Warm-up Poster', kind: 'empirical', sections: Object.keys(sections).map(name => ({ name })) };
  const paper = { outline, sections, refs, figures, abstract: 'A short poster used to load the LaTeX packages.' };
  const dir = path.join(here, 'warmup', 'poster');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'paper.tex'), PK.posterLatex(paper, PK.posterFromPaper(paper)));
}
console.log('warmup/: ' + jobs.map(j => j.dir).join(', ') + ', poster');
