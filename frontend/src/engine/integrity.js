// Paper mode's integrity gate: PaperOrchestra's AI failure modes (skills/shared/ai_failure_modes.md) and
// the deterministic parts of its claim-evidence audit (numeric consistency, metric sanity, redaction scan,
// citation coverage, figure lint, safe revisions), checked with no model. "confirmed" problems stop the
// paper until they are fixed or the author decides; "suspected" ones go to the reviewer and become
// warnings at the top of paper.tex. Mode numbers follow PaperOrchestra; 8 is its redaction scan.

export const MODES = {
  2: 'Citation doesn\'t support the number',
  3: 'Result not in your notes',
  4: 'Claim needs an ablation',
  5: '"Surprising" with no support',
  6: 'Method detail not in your notes',
  7: 'Abstract misses your main result',
  8: 'Private details',
  9: 'Figure never mentioned',
  10: 'Mentions the notes it was written from'
};
// Found in a live paper: "Training follows the protocol described in the author's notes", and
// "a learning rate of three times ten to the power minus five" (a number in words escapes every check).
const LEAK = /\b(?:the\s+)?authors?['’]?s?['’]?\s+notes\b|\b(?:provided|given|supplied|original)\s+notes\b|\b(?:in|from|per|according to|described in|reported in|listed in|stated in)\s+the\s+notes\b|\bthe\s+notes\s+(?:say|says|state|states|show|shows|report|reports|provide|provides|describe|describes|list|lists|mention|mentions)\b/i;
const SPELLED = /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s\u2010\u2011-]+(?:hundred|thousand|million|billion|point)\b|\bten\s+to\s+the\s+(?:power|minus)\b/i;
const CITE_RE = /\[\s*@[^\]]*\]/g;
const keysOf = s => {
  const out = [];
  (String(s).match(CITE_RE) || []).forEach(m => m.replace(/[[\]\s]/g, '').split(/[;,]/).forEach(k => { k = k.replace(/^@/, ''); if (k && !out.includes(k)) out.push(k); }));
  return out;
};
const strip = t => String(t || '').replace(/^\s*#{1,3}[^\n]*\n+/, '').trim();
/** Numbers as they compare: 91.20 = 91.2, 1,200 = 1200. */
export function numberSet(text) {
  return new Set((String(text || '').replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) || []).map(n => String(parseFloat(n))));
}
// Not results: years, section/figure/table numbers, model and software versions.
const NOT_A_RESULT = /(?:GPT|LLaMA|Llama|Claude|Gemini|Qwen|Mistral|Phi|Python|CUDA|PyTorch|TensorFlow|version|v|Section|Sec\.|Table|Figure|Fig\.|Eq\.|Equation|Chapter|Appendix|Step|Algorithm|Line)[\s-]?$/i;
/** The numbers in a sentence that state a result: decimals, percentages, and numbers of three or more digits. */
export function claimNumbers(sentence) {
  const s = String(sentence).replace(CITE_RE, ' ').replace(/(\d),(?=\d{3}\b)/g, '$1'), out = [];
  const re = /\d+(?:\.\d+)?\s?%|\d+\.\d+|\d{3,}/g;
  let m;
  while ((m = re.exec(s))) {
    const before = s.slice(Math.max(0, m.index - 14), m.index), after = s.slice(m.index + m[0].length, m.index + m[0].length + 2);
    if (/[\w.]$/.test(before) && !/[\s(]$/.test(before)) continue;         // part of a word or a longer number
    if (/^(\.?\d|[A-Za-z])/.test(after)) continue;                         // 3.5x, 3D, 2023a, 1.2.3
    if (NOT_A_RESULT.test(before)) continue;
    if (!/[.%]/.test(m[0]) && /^(1[89]|20)\d\d$/.test(m[0])) continue;        // a year
    out.push(m[0].replace(/\s/g, ''));
  }
  return out;
}
/** Sentences of a section, with table rows as their own "sentences" (headings and figure lines skipped). */
export function sentencesOf(text) {
  const out = [];
  String(text || '').split('\n').forEach(line => {
    const t = line.trim();
    if (!t || /^#/.test(t) || /^\[\[fig\d+\]\]$/.test(t) || /^\|?\s*:?-{2,}/.test(t)) return;
    if (/^\|/.test(t)) { out.push(t); return; }
    t.replace(/^([-*+]|\d+[.)])\s+/, '').split(/(?<=[.!?])\s+(?=[A-Z[(])/).forEach(s => { if (s.trim()) out.push(s.trim()); });
  });
  return out;
}
const METRICS = /\b(accuracy|precision|recall|f1|auc|roc|bleu|rouge|meteor|perplexity|latency|throughput|error rate|mae|rmse|mse|wer|cer|map|ndcg|mrr|speed-?up|win rate|pass@\d+|success rate|top-\d)\b/gi;
const REDACT = [
  ['an email address', /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/],
  ['a file path from a computer', /(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)[A-Za-z0-9._-]+/],
  ['an IP address', /\b(?:\d{1,3}\.){3}\d{1,3}\b/],
  ['something that looks like a secret key', /\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[bp]-[A-Za-z0-9-]{10,}|hf_[A-Za-z0-9]{20,})/]
];

/**
 * Problems in a paper: [{ mode, level: 'confirmed' | 'suspected', section, sentence, problem, fix }].
 * `p` has notes, refs (with abstracts), sections {name: markdown}, abstract, outline.kind, figures, venue.
 */
export function gateFindings(p) {
  const notes = String(p.notes || ''), have = numberSet(notes), low = notes.toLowerCase(), out = [], seen = new Set();
  const refs = {};
  (p.refs || []).forEach(r => { refs[r.key] = r; });
  const ablation = /ablat|without|w\/o|remov|disabl|baseline/i.test(notes);
  const add = (mode, level, section, sentence, problem, fix) => {
    const id = mode + '|' + section + '|' + sentence + '|' + problem;
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ mode: mode, level: level, section: section, sentence: sentence, problem: problem, fix: fix });
  };
  const parts = Object.keys(p.sections || {}).map(n => [n, strip(p.sections[n])]);
  if (p.abstract) parts.push(['Abstract', String(p.abstract)]);
  for (const [name, text] of parts) {
    const methodish = /method|approach|implementation|setup|experiment|training|model/i.test(name);
    for (const s of sentencesOf(text)) {
      const keys = keysOf(s), ours = /\b(our|we|us|proposed)\b/i.test(s);
      for (const n of claimNumbers(s)) {
        const v = String(parseFloat(n));
        if (/%$/.test(n) && parseFloat(n) > 100 && !/increas|improv|faster|more|growth|gain|higher|speed|reduc|times/i.test(s)) {
          add(3, 'confirmed', name, s, n + ' is not a possible value here.', 'Check the number against your notes.');
          continue;
        }
        if (have.has(v)) {
          // The author's own number credited to a cited paper (a live paper wrote "GCN attains 0.84 [11]"
          // with 0.84 from the author's runs): flagged unless the sentence says it is the author's result.
          if (keys.length && !ours && !keys.some(k => refs[k] && numberSet(refs[k].abstract).has(v))) {
            add(2, 'confirmed', name, s, n + ' is from your own results, but this sentence credits it to ' + keys.map(k => '[@' + k + ']').join(' ') + '.',
              'Say it is your result ("in our experiments"), or keep the citation only for the method.');
          }
          continue;
        }
        if (keys.length) {
          if (!keys.some(k => refs[k] && numberSet(refs[k].abstract).has(v))) {
            add(2, 'confirmed', name, s, n + ' is credited to ' + keys.map(k => '[@' + k + ']').join(' ') + ', but the abstract of that paper doesn\'t contain it.', 'Remove the number or say only what the cited abstract says.');
          }
        } else if (methodish && ours) add(6, 'confirmed', name, s, 'The method detail ' + n + ' isn\'t in your notes.', 'Use only settings from your notes.');
        else add(3, 'confirmed', name, s, n + ' isn\'t in your notes or in a cited abstract.', 'Remove it, or use a number from your notes.');
      }
      if (!keys.length && ours && !ablation && /\b(essential|critical|crucial|indispensable|key to (?:the )?(?:performance|success|results?|gains?))\b/i.test(s)) {
        add(4, 'confirmed', name, s, 'This calls part of the method essential, but your notes have no ablation that removes it.', 'Say what the results show, without calling it essential.');
      } else if (!keys.length && ours && !ablation && /\b(improves?|boosts?|increases?)\b[^.]{0,30}\b(performance|accuracy|results?|quality)\b/i.test(s)) {
        add(4, 'suspected', name, s, 'This says a component improves results, but your notes have no comparison without it.', 'Compare only what your notes compare.');
      }
      if (!keys.length && /\b(surprising(?:ly)?|unexpected(?:ly)?|counter-?intuitive(?:ly)?)\b/i.test(s)) {
        add(5, 'confirmed', name, s, 'A "surprising" result with no citation for what was expected. PaperOrchestra treats this as a sign of a bug, not a finding.', 'Describe the result plainly, or cite the work that expected otherwise.');
      }
      if (methodish && ours) {
        const opt = s.match(/\b(AdamW|Adam|SGD|RMSprop|Adagrad|LAMB|Adafactor|Lion)\b/);
        if (opt && !new RegExp('\\b' + opt[1] + '\\b', 'i').test(notes)) add(6, 'confirmed', name, s, 'The optimizer ' + opt[1] + ' isn\'t in your notes.', 'Use only settings from your notes.');
        const hp = s.match(/\b(learning rate|batch size|epochs?|dropout|weight decay|warm-?up|hidden size|layers|heads)\b/i);
        if (hp && !low.includes(hp[1].toLowerCase().replace(/s$/, ''))) add(6, 'suspected', name, s, 'Your notes don\'t mention the ' + hp[1].toLowerCase() + '.', 'Leave it out unless your notes give it.');
      }
      REDACT.forEach(([what, re]) => { if (re.test(s)) add(8, 'confirmed', name, s, 'This sentence contains ' + what + '.', 'Remove it before you share the paper.'); });
      if (LEAK.test(s)) add(10, 'confirmed', name, s, 'This sentence talks about the notes the paper was written from.', 'Write as the authors ("we train with AdamW"), without mentioning any notes.');
      const spelled = s.match(SPELLED);
      if (spelled) add(3, 'confirmed', name, s, 'A number is written in words ("' + spelled[0] + '"), so it can\'t be checked against your notes.', 'Write it in digits, exactly as in your notes.');
      if (p.venue && p.venue.anonymous && /\b(corresponding author|our (?:previous|prior|earlier) (?:work|paper))\b/i.test(s)) {
        add(8, 'confirmed', name, s, 'This could reveal who the authors are, and this venue reviews anonymously.', 'Refer to your earlier work in the third person.');
      }
    }
  }
  // 7: the framing. With results in the notes, the abstract must mention the main one.
  if (p.abstract && have.size >= 3) {
    const metrics = [...new Set((notes.match(METRICS) || []).map(m => m.toLowerCase()))];
    const abs = String(p.abstract), absLow = abs.toLowerCase();
    if (metrics.length && !claimNumbers(abs).some(n => have.has(String(parseFloat(n)))) && !metrics.some(m => absLow.includes(m))) {
      add(7, 'suspected', 'Abstract', '', 'The abstract doesn\'t mention your main result (' + metrics.slice(0, 2).join(', ') + ').', 'State the main result from your notes in the abstract.');
    }
  }
  // 9: a figure the text never refers to (PaperOrchestra's figure lint).
  (p.figures || []).forEach((f, i) => {
    const all = Object.values(p.sections || {}).join('\n');
    if (!new RegExp('\\b(Figure|Fig\\.)\\s*' + (i + 1) + '\\b').test(all)) add(9, 'suspected', f.section, '', 'Figure ' + (i + 1) + ' is never referred to in the text.', 'Refer to it as Figure ' + (i + 1) + ' where it is discussed.');
  });
  return out;
}
export const confirmed = list => list.filter(f => f.level === 'confirmed');

/** Remove the flagged sentences (and table rows). Returns {sections, abstract, removed}. */
export function removeFlagged(p, findings) {
  const sections = Object.assign({}, p.sections);
  let abstract = String(p.abstract || ''), removed = 0;
  const cut = (text, s) => {
    if (!s || !text.includes(s)) return text;
    removed++;
    if (/^\|/.test(s)) return text.split('\n').filter(l => l.trim() !== s).join('\n');
    return text.split(s).join('').replace(/[ \t]{2,}/g, ' ').replace(/ +\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  };
  confirmed(findings).forEach(f => {
    if (f.section === 'Abstract') abstract = cut(abstract, f.sentence).trim();
    else if (sections[f.section] != null) sections[f.section] = cut(sections[f.section], f.sentence);
  });
  return { sections: sections, abstract: abstract, removed: removed };
}
/**
 * PaperOrchestra's safe-revision rules: a revised section is kept only if it adds no new confirmed
 * problems and no new statements about limitations (outside a Limitations section).
 */
export function revisionProblem(p, name, before, after) {
  const count = text => confirmed(gateFindings(Object.assign({}, p, { sections: { [name]: text }, abstract: '', figures: [] }))).length;
  const lim = t => (String(t).match(/\blimitations?\b/gi) || []).length;
  if (count(after) > count(before)) return 'it added numbers or claims that aren\'t in your notes';
  if (!/limitation/i.test(name) && lim(after) > lim(before)) return 'it added statements about limitations, which PaperOrchestra doesn\'t allow in a revision';
  return '';
}
/** The share of the references cited in the Introduction and Related Work (PaperOrchestra asks for 90%). */
export function citationCoverage(p) {
  const pool = (p.refs || []).length;
  if (!pool) return { cited: 0, pool: 0, share: 1 };
  const text = Object.keys(p.sections || {}).filter(n => /introduction|related work|literature|background/i.test(n)).map(n => p.sections[n]).join('\n');
  const known = new Set(p.refs.map(r => r.key)), cited = keysOf(text).filter(k => known.has(k)).length;
  return { cited: cited, pool: pool, share: cited / pool };
}
/** The warning lines at the top of paper.tex, as PaperOrchestra writes them. */
export function texWarnings(findings) {
  return findings.map(f => '% WARNING: Potential failure mode ' + f.mode + ' (' + MODES[f.mode] + ') in ' + f.section + ': ' + f.problem.replace(/\n/g, ' ') + ' Verify before submission.');
}
