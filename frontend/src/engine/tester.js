// The tester: after a build or a change, a model writes a few short checks a person would do in the app
// ("type this, click that, see this"), the runner inside the preview (runner.js) does them, and what fails is
// fixed and checked again. Like Antigravity's browser agent, with the preview's sample data instead of a
// real backend.

export const MAX_TESTS = 3;
export const MAX_STEPS = 8;
export const TEST_FIX_ROUNDS = 2;

const unquote = s => String(s || '').trim().replace(/[.;]+$/, '').trim().replace(/^(["'“‘`])([\s\S]*)(["'”’`])$/, '$2').trim();
const OP = /^(click|tap|press|hit|type|fill(?: in)?|enter|write|select|choose|pick|check|tick|uncheck|untick|see|expect|verify|not see|don'?t see|do not see|no longer see|wait)\b[:\s]*(.*)$/i;

/** One step line ("click "Add"", "type "Name" = Bench press", "see "Bench press"") or null. */
export function parseStep(line) {
  const m = OP.exec(String(line || '').trim());
  if (!m) return null;
  const word = m[1].toLowerCase(), rest = m[2].trim();
  const pair = () => {
    let i = rest.search(/\s*=\s*/);
    if (i > 0) return [unquote(rest.slice(0, i)), unquote(rest.slice(i).replace(/^\s*=\s*/, ''))];
    const into = /^(.+?)\s+(?:into|in)\s+(.+)$/i.exec(rest);   // type "Milk" into "Item"
    if (into) return [unquote(into[2]), unquote(into[1])];
    return null;
  };
  if (/^(type|fill|enter|write)/.test(word)) {
    if (word === 'enter' && /^(key)?$/i.test(rest)) return { op: 'press', target: 'Enter' };
    const p = pair();
    return p && p[0] ? { op: 'type', target: p[0], value: p[1] } : null;
  }
  if (/^(select|choose|pick)/.test(word)) {
    const p = pair();
    return p && p[0] ? { op: 'select', target: p[0], value: p[1] } : null;
  }
  if (/^(press|hit)/.test(word)) return { op: 'press', target: unquote(rest) || 'Enter' };
  // click "Delete" next to "Bench press": the Delete button in the row that shows Bench press.
  const near = /^["“'‘`](.+?)["”'’`]\s*(?:button|link|checkbox)?\s+(?:next to|near|beside|for|in the row (?:with|of)|in the same row as|in the card (?:with|of)|on|of|in)\s+["“'‘`](.+)["”'’`]$/i.exec(rest.replace(/[.;]+$/, ''));
  const aim = op => (near ? { op: op, target: near[1].trim(), near: near[2].trim() } : { op: op, target: unquote(rest.replace(/^on\s+/i, '').replace(/\s+(button|link|checkbox)$/i, '')) });
  if (/^(check|tick)$/.test(word)) return rest ? aim('check') : null;
  if (/^(uncheck|untick)$/.test(word)) return rest ? aim('uncheck') : null;
  if (/^(click|tap)$/.test(word)) return rest ? aim('click') : null;
  if (/^(see|expect|verify)$/.test(word)) return rest ? { op: 'see', target: unquote(rest) } : null;
  if (/see$/.test(word)) return rest ? { op: 'notsee', target: unquote(rest) } : null;
  if (word === 'wait') { const n = /(\d+(?:\.\d+)?)\s*(ms|s|seconds?)?/i.exec(rest); return { op: 'wait', value: n ? Math.round(+n[1] * (/^s/i.test(n[2] || '') ? 1000 : 1)) : 500 }; }
  return null;
}

/** The checks in a tester's answer: [{ name, steps }], at most MAX_TESTS of at most MAX_STEPS steps. */
export function parseTests(text) {
  const out = [];
  let cur = null;
  String(text || '').replace(/\r/g, '').split('\n').forEach(raw => {
    const line = raw.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s*)/, '').trim();
    const head = /^(?:#+\s*)?[*_]*\s*(?:TEST|CHECK)\s*\d*\s*[:.-]\s*(.+?)[*_]*$/i.exec(line);
    if (head) { cur = { name: head[1].replace(/[*`]/g, '').trim().slice(0, 80), steps: [] }; out.push(cur); return; }
    if (!cur || !line) return;
    const s = parseStep(line.replace(/[*`]/g, m => (m === '`' ? '"' : '')));
    if (s && cur.steps.length < MAX_STEPS) cur.steps.push(s);
  });
  return out.filter(t => t.steps.length && t.steps.some(s => s.op !== 'wait')).slice(0, MAX_TESTS);
}

/** A step as a person reads it. */
export function stepText(s) {
  const q = v => '"' + v + '"';
  switch (s.op) {
    case 'type': return 'type ' + q(s.value) + ' into ' + q(s.target);
    case 'select': return 'pick ' + q(s.value) + ' in ' + q(s.target);
    case 'press': return 'press ' + (s.target || 'Enter');
    case 'see': return 'see ' + q(s.target);
    case 'notsee': return 'no longer see ' + q(s.target);
    case 'wait': return 'wait ' + s.value + ' ms';
    default: return s.op + ' ' + q(s.target) + (s.near ? ' next to ' + q(s.near) : '');
  }
}

/** The page outline from the runner, as text for the tester. */
export function outlineText(o) {
  if (!o) return '';
  const lines = [];
  if (o.headings && o.headings.length) lines.push('Headings: ' + o.headings.map(h => '"' + h + '"').join(', '));
  if (o.fields && o.fields.length) lines.push('Fields: ' + o.fields.map(f => '"' + (f.name || '(no label)') + '" (' + f.type + (f.options ? ': ' + f.options.map(x => '"' + x + '"').join(', ') : '') + ')').join(', '));
  if (o.controls && o.controls.length) lines.push('Buttons and links: ' + o.controls.map(c => '"' + c + '"').join(', '));
  if (o.text) lines.push('Text on the page:\n' + o.text);
  return lines.join('\n');
}

/** Something to try: a field to fill or a button that isn't just navigation. */
export const canTest = o => !!o && ((o.fields && o.fields.length > 0) || (o.controls && o.controls.length > 2));

export function testerSystem() {
  return [
    'You are the tester on a small team that builds apps with Forge. The app is built. Forge will try it in the browser preview the way a person would, following your checks exactly.',
    'Write 1 to ' + MAX_TESTS + ' checks of the app\'s main features, the ones the user asked for. Each check is a few steps a person does, then what they should see.',
    '',
    'Reply in exactly this format, nothing else:',
    'TEST: <what it checks, a few words>',
    '- type "<field label or placeholder>" = <text to type>',
    '- select "<field label>" = <option>',
    '- check "<checkbox label>"',
    '- click "<words on the button or link>"',
    '- click "<words on the button>" next to "<text in its row>"   (when every row has the same button, like Delete)',
    '- press Enter',
    '- see "<text that must appear>"',
    '- not see "<text that must be gone>"',
    '',
    'Rules:',
    '- At most ' + MAX_STEPS + ' steps per check. After every action that changes something, a see or not see step proves it worked.',
    '- Name fields and buttons with the words in the page outline or the code: a label, a placeholder, or the text on a button. Use a #id only when there are no words.',
    '- Type new, specific text (for example "Bench press 3x10"), so see finds exactly that and not the sample data.',
    '- The checks run in order on the same page and keep their data, so a later check can delete what an earlier one added.',
    '- Check what the page shows, never a pop-up, a download, a new tab or another site. Skip features that need a real server, an account or payment.'
  ].join('\n');
}

export function testerPrompt(o) {
  return '# What the user asked for\n' + String(o.goal || '').slice(0, 3000) + '\n\n' +
    (o.focus ? '# The change just made\n' + String(o.focus).slice(0, 1500) + '\nCheck this change first.\n\n' : '') +
    '# The page in the preview now\n' + outlineText(o.outline) + '\n\n' +
    (o.code ? '# The code of the screens\n' + o.code + '\n\n' : '') +
    '# Your task now\nWrite the checks in the format above.';
}

/** The code of the main screens for the tester, at most `max` characters. */
export function screenCode(files, max) {
  const limit = max || 9000;
  const paths = Object.keys(files || {}).filter(p => /\.(html|jsx|tsx|js|vue|svelte)$/.test(p) && !/node_modules|dist\/|(^|\/)(backend|server|api|tests?|scripts)\//.test(p) &&
    !/(vite|eslint|jest|vitest)\.config|forge-ui|\.test\.|\.min\./.test(p))
    .sort((a, b) => rank(a) - rank(b) || a.length - b.length);
  let out = '', left = limit;
  for (const p of paths) {
    if (left < 400) break;
    const body = String(files[p]).slice(0, Math.min(left - 100, 4000));
    out += '## ' + p + '\n```\n' + body + '\n```\n';
    left -= body.length + p.length + 12;
  }
  return out.trim();
}
const rank = p => (/(^|\/)(App|app|main|index)\.(jsx|tsx|js|html)$/.test(p) ? 0 : /components?\//.test(p) ? 1 : 2);

/** The fix request for the checks that failed. */
export function testFixPrompt(tests, results) {
  const parts = [];
  results.forEach((r, i) => {
    if (!r || r.ok) return;
    const t = tests[i], lines = ['TEST: ' + t.name];
    t.steps.forEach((s, j) => {
      const res = r.steps[j];
      if (!res) return;
      lines.push((res.ok ? '  passed: ' : '  FAILED: ') + stepText(s) + (res.ok ? '' : ': ' + res.why));
    });
    if (r.errors && r.errors.length) lines.push('  Errors in the page during this check: ' + r.errors.join(' | '));
    if (r.page) lines.push('  The page showed:\n' + r.page.split('\n').map(l => '    ' + l).join('\n'));
    parts.push(lines.join('\n'));
  });
  return 'Forge tried the app in the preview the way a person would. These checks failed:\n\n' + parts.join('\n\n') +
    '\n\nFix the app so a person can do this, with FILE or EDIT blocks. If the app already does it and only the check was wrong ' +
    '(a field or button with other words, a step it does not need), write no files and say so in one sentence.';
}

/** One line for the chat about the checks. */
export function testSummary(tests, results, o) {
  const ok = results.filter(r => r && r.ok).length, names = tests.map(t => t.name);
  const fixed = o && o.fixes ? ', after ' + o.fixes + ' fix round' + (o.fixes === 1 ? '' : 's') : '';
  if (ok === tests.length) return 'The tester tried the app in the preview: ' + (tests.length === 1 ? 'the check passed' : 'all ' + tests.length + ' checks passed') + fixed + ' (' + names.join('; ') + ').';
  const bad = tests.filter((t, i) => !(results[i] && results[i].ok)).map(t => t.name);
  return 'The tester tried the app in the preview: ' + ok + ' of ' + tests.length + ' checks passed' + fixed + '. Still failing: ' + bad.join('; ') + '.';
}
