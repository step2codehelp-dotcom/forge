// Talks to the FastAPI backend under /api.
const $ = id => document.getElementById(id);
const VIEW_TITLES = { all: 'All items', open: 'To do', done: 'Done' };
let items = [];
let view = 'all';

async function request(path, options = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && (data.error || data.detail)) || `Request failed (${res.status})`);
  return data;
}

function showError(message) {
  $('errorText').textContent = message;
  $('error').hidden = !message;
  $('statusDot').className = message ? 'dot err' : 'dot ok';
  $('statusText').textContent = message ? 'Server not reachable' : 'Saved in your database';
}

/** "Added 3 days ago" from SQLite's "YYYY-MM-DD HH:MM:SS" (UTC). */
function added(value) {
  const d = new Date(String(value || '').replace(' ', 'T') + 'Z');
  if (!value || isNaN(d)) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  return days < 1 ? 'Added today' : days === 1 ? 'Added yesterday' : days < 30 ? `Added ${days} days ago` : 'Added ' + d.toLocaleDateString();
}

async function act(work) {
  try {
    await work();
    await load();
  } catch (e) {
    showError(e.message);
  }
}

function render() {
  const open = items.filter(i => !i.done).length, done = items.length - open;
  const count = { all: items.length, open, done };
  $('summary').textContent = items.length ? `${open} to do · ${done} done` : 'Start by adding something below';
  $('statAll').textContent = items.length;
  $('statOpen').textContent = open;
  $('statDone').textContent = done;
  const share = items.length ? done / items.length : 0;
  $('meter').style.setProperty('--v', share);
  $('meter').setAttribute('aria-label', Math.round(share * 100) + '% done');
  $('viewTitle').textContent = VIEW_TITLES[view];
  for (const b of document.querySelectorAll('#views [data-view]')) {
    const on = b.dataset.view === view;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  for (const c of document.querySelectorAll('[data-count]')) c.textContent = count[c.dataset.count];

  const q = $('search').value.trim().toLowerCase();
  const shown = items.filter(i => (view === 'open' ? !i.done : view === 'done' ? i.done : true) && (!q || i.title.toLowerCase().includes(q)));
  const [emptyTitle, emptyText] = !items.length ? ['Nothing here yet', 'Add your first item above. It is saved in your database.']
    : q ? ['No matches', `Nothing matches “${$('search').value.trim()}”. Try another word.`]
    : view === 'done' ? ['Nothing done yet', 'Tick an item when you finish it and it shows up here.']
      : ['All done', 'Every item is ticked off.'];
  $('emptyTitle').textContent = emptyTitle;
  $('emptyText').textContent = emptyText;
  $('empty').hidden = shown.length > 0;

  const list = $('items');
  list.replaceChildren();
  for (const item of shown) {
    const li = document.createElement('li');
    li.className = item.done ? 'done' : '';
    const label = document.createElement('label');
    label.className = 'grow';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = item.done;
    box.addEventListener('change', () => act(() => request(`/items/${item.id}`, { method: 'PATCH', body: { done: box.checked } })));
    const span = document.createElement('span');
    span.textContent = item.title;
    label.append(box, span);
    const when = document.createElement('span');
    when.className = 'meta';
    when.textContent = added(item.createdAt);
    const del = document.createElement('button');
    del.className = 'icon-btn';
    del.type = 'button';
    del.title = 'Delete';
    del.setAttribute('aria-label', 'Delete ' + item.title);
    const icon = document.createElement('i');
    icon.className = 'icon icon-trash';
    icon.setAttribute('aria-hidden', 'true');
    del.append(icon);
    del.addEventListener('click', () => act(() => request(`/items/${item.id}`, { method: 'DELETE' })));
    li.append(label, when, del);
    list.append(li);
  }
}

async function load() {
  try {
    items = await request('/items');
    render();
    showError('');
  } catch (e) {
    showError(e.message + ' Is the server running? Start it with python run.py.');
  }
}

$('addForm').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('title').value.trim();
  if (!title) return;
  act(async () => {
    await request('/items', { method: 'POST', body: { title } });
    $('title').value = '';
  });
});
$('retry').addEventListener('click', load);
$('search').addEventListener('input', render);
$('views').addEventListener('click', e => {
  const b = e.target.closest('[data-view]');
  if (!b) return;
  view = b.dataset.view;
  render();
});

load();
