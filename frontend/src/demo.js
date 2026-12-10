// The app at work, in the home page's hero. The page's HTML is the finished state; this plays the
// build from an empty chat and then loops: the prompt is typed and sent, the steps run one by one,
// the editor fills with code, the live preview opens and the habits tick themselves off.
// It waits while the frame is off screen or the tab is hidden, and doesn't run for reduced motion.

const CODE = {
  'index.html': [
    '<t>&lt;!doctype</t> <a>html</a><t>&gt;</t>',
    '<t>&lt;html</t> <a>lang</a>=<s>"en"</s><t>&gt;</t>',
    '<t>&lt;head&gt;</t>',
    '  <t>&lt;meta</t> <a>charset</a>=<s>"utf-8"</s><t>&gt;</t>',
    '  <t>&lt;title&gt;</t>Habits<t>&lt;/title&gt;</t>',
    '<t>&lt;/head&gt;</t>',
    '<t>&lt;body&gt;</t>',
    '  <t>&lt;section</t> <a>class</a>=<s>"week"</s><t>&gt;</t>',
    '    <t>&lt;h1&gt;</t>This week<t>&lt;/h1&gt;</t>',
    '    <t>&lt;div</t> <a>id</a>=<s>"grid"</s><t>&gt;&lt;/div&gt;</t>',
    '    <t>&lt;button</t> <a>id</a>=<s>"add"</s><t>&gt;</t>+ Add a habit<t>&lt;/button&gt;</t>',
    '  <t>&lt;/section&gt;</t>',
    '  <t>&lt;script</t> <a>src</a>=<s>"app.js"</s><t>&gt;&lt;/script&gt;</t>',
    '<t>&lt;/body&gt;</t>'
  ],
  'app.js': [
    '<k>const</k> habits = load(<s>\'habits\'</s>) ?? [];',
    '<k>const</k> days = [<s>\'M\'</s>, <s>\'T\'</s>, <s>\'W\'</s>, <s>\'T\'</s>, <s>\'F\'</s>, <s>\'S\'</s>, <s>\'S\'</s>];',
    '',
    '<c>// Days in a row, counting back from today</c>',
    '<k>function</k> <f>streak</f>(habit) {',
    '  <k>let</k> n = <n>0</n>;',
    '  <k>for</k> (<k>let</k> d = today(); habit.done[d]; d--) n++;',
    '  <k>return</k> n;',
    '}',
    '',
    '<k>function</k> <f>render</f>() {',
    '  grid.innerHTML = habits.map(row).join(<s>\'\'</s>);',
    '  save(<s>\'habits\'</s>, habits);',
    '}'
  ]
};
const PROMPT = 'Build a habit tracker with streaks and a weekly grid';
const NEXT = 'Make the grid start on Monday';

export function playDemo(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const q = sel => root.querySelector('[data-d="' + sel + '"]');
  const el = {
    thread: q('thread'), ask: q('ask'), meta: q('meta'), time: q('time'), steps: q('steps'), head: q('head'),
    text: q('text'), file: q('file'), composer: q('composer'), input: q('input'), code: q('code'), url: q('url'), app: q('app')
  };
  const stepEls = [...root.querySelectorAll('[data-step]')];
  const tabs = [...root.querySelectorAll('[data-tab]')];
  const panes = [...root.querySelectorAll('[data-pane]')];
  const fileTabs = [...root.querySelectorAll('[data-file]')];
  const ticks = [...root.querySelectorAll('.ha-row i')];
  const tickOn = ticks.map(i => i.classList.contains('y'));
  const streaks = [...root.querySelectorAll('[data-streak]')];
  const textFull = el.text.textContent;
  if (!el.thread || !el.code) return;

  // ---- pacing: waits pause while the frame is off screen or the tab is hidden
  let onScreen = false, wake = null;
  const ready = () => onScreen && !document.hidden;
  const resume = () => { if (ready() && wake) { const w = wake; wake = null; w(); } };
  new IntersectionObserver(([en]) => { onScreen = en.isIntersecting; resume(); }, { threshold: 0.15 }).observe(root);
  document.addEventListener('visibilitychange', resume);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function wait(ms) {
    await sleep(ms);
    while (!ready()) await new Promise(r => { wake = r; });
  }

  // ---- small helpers
  const show = (node, on) => node.classList.toggle('dz-hide', !on);
  function tab(name) {
    tabs.forEach(t => t.classList.toggle('on', t.dataset.tab === name));
    panes.forEach(p => p.classList.toggle('on', p.dataset.pane === name));
  }
  function setStep(i, state) {
    const s = stepEls[i];
    s.classList.remove('dz-todo', 'dz-run');
    if (state !== 'done') s.classList.add('dz-' + state);
  }
  function setLines(i, n) { const em = stepEls[i].querySelector('[data-lines]'); if (em) em.textContent = n + ' lines'; }
  async function type(node, text, speed) {
    node.textContent = '';
    for (let i = 1; i <= text.length; i++) { node.textContent = text.slice(0, i); await wait(speed + (text[i - 1] === ' ' ? speed * 0.6 : 0)); }
  }
  async function writeFile(name, stepIndex) {
    fileTabs.forEach(f => f.classList.toggle('on', f.dataset.file === name));
    el.code.innerHTML = '';
    const lines = CODE[name], total = Number(stepEls[stepIndex].querySelector('[data-lines]').dataset.lines);
    for (let i = 0; i < lines.length; i++) {
      const row = document.createElement('div');
      row.className = 'cl';
      // <t>…</t> and friends in CODE are token colours: tag, attribute, string, keyword, comment, function, number
      row.innerHTML = '<span class="cn">' + (i + 1) + '</span>' +
        (lines[i] || ' ').replace(/<(\/?)([tasckfn])>/g, (m, close, k) => close ? '</span>' : '<span class="x-' + k + '">');
      el.code.appendChild(row);
      el.code.scrollTop = el.code.scrollHeight;
      setLines(stepIndex, Math.round(total * (i + 1) / lines.length));
      await wait(lines[i] ? 105 : 55);
    }
  }
  let clock = null;
  function startClock() {
    const t0 = performance.now();
    el.time.textContent = 'working';
    clock = setInterval(() => { el.time.textContent = Math.max(1, Math.round((performance.now() - t0) / 1000)) + 's'; }, 250);
  }
  function stopClock() { clearInterval(clock); clock = null; }

  function reset() {
    stopClock();
    [el.ask, el.meta, el.steps, el.text, el.file].forEach(n => show(n, false));
    stepEls.forEach((s, i) => { setStep(i, 'todo'); setLines(i, 0); });
    el.steps.classList.add('dz-busy');
    el.head.textContent = 'Working…';
    el.text.textContent = '';
    el.input.textContent = '';
    el.code.innerHTML = '';
    el.url.classList.remove('dz-load');
    el.app.classList.add('dz-blank');
    ticks.forEach(i => i.classList.remove('y'));
    streaks.forEach(s => { s.textContent = '0 days'; });
    tab('editor');
    fileTabs.forEach(f => f.classList.toggle('on', f.dataset.file === 'index.html'));
    root.classList.remove('dz-fade');
  }

  async function play() {
    reset();
    await wait(700);
    // the prompt is typed and sent
    el.composer.classList.add('dz-focus');
    await type(el.input, PROMPT, 34);
    await wait(380);
    el.composer.classList.add('dz-send');
    await wait(220);
    el.input.textContent = '';
    el.composer.classList.remove('dz-send', 'dz-focus');
    show(el.ask, true);
    await wait(450);
    show(el.meta, true); startClock();
    await wait(350);
    show(el.steps, true);

    // the steps
    const head = i => { el.head.textContent = 'Working · step ' + (i + 1) + ' of ' + stepEls.length; };
    head(0); setStep(0, 'run');
    await wait(1100);
    setStep(0, 'done');
    head(1); setStep(1, 'run');
    await writeFile('index.html', 1);
    setStep(1, 'done');
    head(2); setStep(2, 'run');
    await writeFile('app.js', 2);
    setStep(2, 'done');
    head(3); setStep(3, 'run');
    await wait(900);
    setStep(3, 'done');
    head(4); setStep(4, 'run');
    tab('preview');
    el.url.classList.add('dz-load');
    await wait(800);
    el.app.classList.remove('dz-blank');
    setStep(4, 'done');
    el.steps.classList.remove('dz-busy');
    el.head.textContent = 'Completed ' + stepEls.length + ' steps';
    stopClock();

    // the habits tick themselves off, row by row
    for (let i = 0; i < ticks.length; i++) {
      if (!tickOn[i]) continue;
      ticks[i].classList.add('y');
      // the streak is the run of ticked days ending at the one just ticked
      const row = ticks[i].closest('.ha-row'), cells = [...row.querySelectorAll('i')];
      let n = 0;
      for (let j = cells.indexOf(ticks[i]); j >= 0 && cells[j].classList.contains('y'); j--) n++;
      row.querySelector('[data-streak]').textContent = n + (n === 1 ? ' day' : ' days');
      await wait(110);
    }

    // the answer, the file card, then the next idea in the composer
    show(el.text, true);
    const words = textFull.split(' ');
    for (let i = 1; i <= words.length; i++) { el.text.textContent = words.slice(0, i).join(' '); await wait(45); }
    await wait(300);
    show(el.file, true);
    await wait(1400);
    el.composer.classList.add('dz-focus');
    await type(el.input, NEXT, 48);
    el.composer.classList.remove('dz-focus');
    await wait(4200);
    root.classList.add('dz-fade');
    await wait(650);
  }

  (async function loop() {
    root.classList.add('dz');
    for (;;) await play();
  })();
}
