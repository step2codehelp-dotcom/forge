// The Agents view: what each project or chat is doing, from its messages. Pure, so it is tested on its own.

// The first line of prose: not a file block, a code fence or the code inside one.
function firstLine(t) {
  let fence = false, block = false;
  for (const raw of String(t || '').split(/\n/)) {
    const line = raw.trim();
    if (/^(`{3,}|~{3,})/.test(line)) { fence = !fence; continue; }
    if (/^<<<\s*(FILE|EDIT)\b/.test(line)) { block = true; continue; }
    if (/^<<<\s*END/.test(line)) { block = false; continue; }
    if (fence || block || !line || /^<<</.test(line)) continue;
    const text = line.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`#>]+/g, '').trim();
    if (text) return text;
  }
  return '';
}
const short = (t, n) => (t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t);

/**
 * The state of a chat's latest work: { state, why, text, prog } or null when it has none.
 * state: working (Forge is on it), needs (waiting for the person), stopped, or done.
 * why (for needs): plan (approve the plan), paused (a model or quota problem), error.
 * prog: { done, total, title } for a build that has started its steps.
 */
export function taskState(chat, running) {
  const msgs = chat.messages || [];
  let last = null;
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'ai') { last = msgs[i]; break; }
  const busy = running != null ? running : !!chat.running;
  if (!last) return busy ? { state: 'working', text: 'Starting', prog: null } : null;
  const run = last.kind === 'run' ? last.run : null;
  const prog = run && run.steps && run.steps.length && run.status !== 'planning' && run.status !== 'replaced'
    ? { done: run.steps.filter(s => s.status === 'done').length, total: run.steps.length, title: (run.steps[Math.min(run.current || 0, run.steps.length - 1)] || {}).title || '' } : null;
  if (busy) {
    const steps = last.steps || [];
    let now = null;
    for (let i = steps.length - 1; i >= 0; i--) if (steps[i].status === 'running') { now = steps[i]; break; }
    return { state: 'working', text: now ? short(now.label + (now.detail ? ' · ' + now.detail : ''), 140) : 'Starting', prog: prog };
  }
  if (run && run.status === 'planning') {
    return { state: 'needs', why: 'plan', text: 'The plan is ready (' + run.steps.length + ' step' + (run.steps.length === 1 ? '' : 's') + '). Approve it, or say what to change.', prog: null };
  }
  const paused = last.paused || (run && run.status === 'paused' && run.paused);
  // Guardrails stopped it: Continue would only be stopped again.
  if (paused && paused.code === 'guardrail') return { state: 'stopped', text: short('Stopped by guardrails: ' + (firstLine(paused.message) || 'the request is not allowed'), 160), prog: prog };
  if (paused) return { state: 'needs', why: 'paused', text: short('Paused: ' + (firstLine(paused.message) || 'it stopped before finishing'), 160), prog: prog };
  if (last.error || (run && run.status === 'failed')) {
    return { state: 'needs', why: 'error', text: short('Stopped with an error: ' + (firstLine(last.error || (run.paused && run.paused.message)) || 'unknown'), 160), prog: prog };
  }
  if ((run && run.status === 'stopped') || /^Stopped\b/.test(last.note || '')) return { state: 'stopped', text: 'Stopped before it finished.', prog: prog };
  return { state: 'done', text: short(firstLine(last.summary || last.text) || firstLine(last.note) || 'Done', 160), prog: prog };
}

/**
 * Chats for the Agents view, grouped: needs (waiting for the person, changed in the last `needsMs`),
 * working, recent (finished or stopped in the last `recentMs`, newest first, at most `recentMax`).
 * Each item is { chat, task }.
 */
export function groupTasks(chats, o) {
  const opt = o || {}, now = opt.now || Date.now(), recentMs = opt.recentMs || 24 * 3600e3, recentMax = opt.recentMax || 12;
  const needsMs = opt.needsMs || 7 * 24 * 3600e3;   // older waits stay in the sidebar, not here
  const out = { needs: [], working: [], recent: [] };
  (chats || []).forEach(c => {
    if (c.readOnly) return;
    const t = taskState(c);
    if (!t) return;
    const item = { chat: c, task: t };
    if (t.state === 'working') out.working.push(item);
    else if (t.state === 'needs') { if (now - (c.updated || c.created || 0) <= needsMs) out.needs.push(item); }
    else if (now - (c.updated || c.created || 0) <= recentMs) out.recent.push(item);
  });
  const at = x => x.chat.updated || x.chat.created || 0;
  out.needs.sort((a, b) => at(b) - at(a));
  out.recent.sort((a, b) => at(b) - at(a));
  out.recent = out.recent.slice(0, recentMax);
  return out;
}
