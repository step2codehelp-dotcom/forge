// What an answer says it changed, checked against the files it really wrote. A model sometimes
// writes "I've added the login page" with no FILE or EDIT block, or names three files and writes one:
// Forge asks again for what is missing instead of passing the claim on as done.

// Words for changing a file, in any tense ("add", "added", "adding", "I'll add").
const VERB = '(?:add(?:s|ed|ing)?|updat(?:e|es|ed|ing)|chang(?:e|es|ed|ing)|creat(?:e|es|ed|ing)|fix(?:es|ed|ing)?|modif(?:y|ies|ied|ying)|' +
  'remov(?:e|es|ed|ing)|replac(?:e|es|ed|ing)|implement(?:s|ed|ing)?|renam(?:e|es|ed|ing)|refactor(?:s|ed|ing)?|' +
  'rewr(?:ite|ites|ote|itten|iting)|edit(?:s|ed|ing)?|adjust(?:s|ed|ing)?|styl(?:e|es|ed|ing)|wir(?:e|es|ed|ing)|insert(?:s|ed|ing)?|' +
  'delet(?:e|es|ed|ing)|register(?:s|ed|ing)?|extend(?:s|ed|ing)?|mov(?:e|es|ed|ing)|put|puts|writ(?:e|es|ing)|wrote|written|' +
  'tweak(?:s|ed|ing)?|swap(?:s|ped|ping)?|hook(?:s|ed|ing)? up|set(?:s|ting)? up|built|build(?:s|ing)?|made|mak(?:e|es|ing))';
const CHANGE_WORD = new RegExp('\\b' + VERB + '\\b', 'i');
// "I'll add", "I have updated", "We now render": the answer says it does the change itself.
const SELF_CLAIM = new RegExp("\\b(?:i|we)(?:'ve|'ll| have| will| am going to|'m going to)?\\s+(?:now\\s+|also\\s+|just\\s+|then\\s+|first\\s+)?" + VERB + '\\b', 'i');
// A list or a sentence that starts with what changed: "Added a dark mode toggle", "- Updated the header".
const LEAD_CLAIM = /(?:^|\n)\s*(?:[-*•]\s*|\d+[.)]\s*)?(?:added|updated|changed|created|fixed|modified|removed|replaced|implemented|renamed|refactored|rewrote|edited|adjusted|styled|wired|inserted|deleted|moved|tweaked|swapped)\b/i;
const DONE_CLAIM = /\bhere(?:'s| is| are) the (?:updated|new|changed|fixed|modified|complete)\b|\bthe (?:change|changes|fix) (?:is|are) (?:done|in place|made|applied)\b|(?:^|\n)\s*done[.!]/i;
// The answer says nothing needs to change: an honest answer that writes no files.
const NO_CHANGE = /\bno (?:other |further |code )?changes? (?:is |are |was |were )?(?:needed|required|necessary)\b|\bnothing (?:else )?(?:needs|has|had) to (?:change|be changed)\b|\bdoes(?:n't| not) need (?:to change|changing|any change)|\b(?:already|is already) (?:there|done|in place|works|exists|has|have|does|uses|shows|handles|includes|supports)\b|\bwithout (?:any )?changes\b|\b(?:can|should|will) stay (?:as it is|the same|unchanged)\b|\b(?:is|are) fine as (?:it is|they are|is)\b/i;
// A clause that mentions a file without changing it ("Header.jsx already imports it", "keep App.css as it is").
const NOT_CHANGED = /\b(?:already|unchanged|untouched|as (?:it )?is|leave|leaves|left|keep|keeps|kept|stays?|no change|not change|n't change|doesn't need|does not need|don't need|do not need|read|reads|see|following|per|according to|from|uses|imports from)\b/i;

/** True when the answer says it made (or is making) a change. */
export function claimsChange(prose) {
  const t = String(prose || '').replace(/\bma(?:ke|de|king) sure\b/gi, '');
  return SELF_CLAIM.test(t) || LEAD_CLAIM.test(t) || DONE_CLAIM.test(t);
}
/** True when the answer says the project needs no change. */
export function saysNoChange(prose) { return NO_CHANGE.test(String(prose || '')); }

// The person's request asks for a change (not a question about the code). Tamil and Tanglish words too:
// "pannu" (do), "podu" (put), "maathu" (change), "sethu/serthu" (add), "neekku" (remove).
const ASK_CHANGE = /^(?:\s*(?:please|pls|plz|kindly|now|also|and|ok(?:ay)?|hey|hi|forge)[\s,]+)*(?:(?:can|could|would|will) you\s+(?:please\s+)?|i (?:want|need|would like) (?:you )?to\s+|let'?s\s+|try to\s+)?(?:add|change|make|fix|remove|delete|update|create|build|implement|put|move|rename|replace|use|set|turn|show(?! me (?:how|what|where|why|which))|hide|style|restyle|improve|redesign|refactor|rewrite|write|insert|connect|convert|translate|increase|decrease|reduce|enlarge|center|align|swap|switch|include|allow|let(?! me (?:know|see|understand))|enable|disable|support|handle|save|store|sort|filter|validate|clean|polish|resize|shrink|extend|split|merge|wire|hook|register|apply|redo|undo|correct|repair|modify|edit|adjust|tweak|limit|display|integrate|generate)\b/i;
const TANGLISH_CHANGE = /\b(?:pannu|pannunga|pannuga|pannidu|panniru|panni\s*(?:kudu|thaa|tha|vidu)|podu|podunga|poduga|maathu|mathu|maathunga|mathunga|maathidu|sethu|serthu|serunga|neekku|neekidu|eduthudu|thookidu)\b/i;
const QUESTION = /\?\s*$|^\s*(?:what|why|how|where|which|who|when|whose|is|are|does|do|did|was|were|explain|describe|tell me|show me how|walk me through|summari[sz]e|list)\b/i;
/** true: the request asks for a change; false: it is a question; null: can't tell. */
export function asksForChange(request) {
  const t = String(request || '').trim();
  if (!t) return null;
  const first = t.split(/\n/)[0];
  if (ASK_CHANGE.test(first) || TANGLISH_CHANGE.test(t)) return true;
  if (QUESTION.test(first)) return false;
  return null;
}

const FILE_RE = /(?:^|[\s`'"(\[*_])((?:[\w@.-]+\/)*[\w@-][\w@.-]*\.(?:jsx?|tsx?|mjs|cjs|css|scss|sass|less|html?|py|json|md|sql|ya?ml|toml|txt|vue|svelte|dart|kt|java|swift|go|rs|rb|php|sh|cmd|ps1|ini|cfg|xml|svg|example))(?=$|[\s`'"),.:;!?\]*_])/g;
// Guides and files Forge owns or a model never writes.
const NOT_CLAIMED = /^(?:FORGE\.md|DESIGN\.md|\.env|package-lock\.json)$|(?:^|\/)(?:node_modules|dist|\.forge|\.venv)\//;

function resolvePath(name, files, changed) {
  const n = name.replace(/^\.\//, '');
  if (files[n] != null || changed.includes(n)) return n;
  const base = n.split('/').pop();
  const all = Object.keys(files).concat(changed.filter(p => files[p] == null));
  const hits = Array.from(new Set(all.filter(p => p === base || p.endsWith('/' + base))));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) {
    // "src/App.jsx" against frontend/src/App.jsx: the longest common ending decides.
    const ends = hits.filter(p => p.endsWith('/' + n) || p === n);
    return ends.length === 1 ? ends[0] : null;
  }
  return n.includes('/') || /\.(?:jsx?|tsx?|css|html?|py|vue|svelte|dart)$/.test(n) ? n : null;
}

/**
 * Files the answer says it changes but wrote no change for: [{ path, said }].
 * `files` is the project, `changed` the paths this request already wrote.
 */
export function missedFiles(prose, files, changed) {
  const t = String(prose || '').replace(/```[\s\S]*?```/g, ' ');
  if (!t.trim()) return [];
  const done = changed || [], out = [], seen = new Set();
  // Clauses: sentences, split again at "and", "then", "so", semicolons and commas, so a guide named
  // in one clause isn't counted as changed by the verb of another.
  const sentences = t.split(/(?<=[.!?])\s+|\n+/);
  for (const s of sentences) {
    if (!CHANGE_WORD.test(s)) continue;
    for (const c of s.split(/;|,\s+|\s+(?:and|then|so|but|while|plus)\s+/i)) {
      if (!CHANGE_WORD.test(c) || NOT_CHANGED.test(c)) continue;
      FILE_RE.lastIndex = 0;
      let m;
      while ((m = FILE_RE.exec(c))) {
        const p = resolvePath(m[1], files || {}, done);
        if (!p || NOT_CLAIMED.test(p) || done.includes(p) || seen.has(p)) continue;
        seen.add(p);
        out.push({ path: p, said: c.trim().slice(0, 200) });
      }
    }
  }
  return out.slice(0, 6);
}
