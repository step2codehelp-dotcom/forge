// Talks to the FastAPI backend under /api.
const $ = id => document.getElementById(id);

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

function render(items) {
  const list = $('items');
  list.replaceChildren();
  $('empty').hidden = items.length > 0;
  const open = items.filter(i => !i.done).length;
  $('summary').textContent = items.length ? `${open} to do · ${items.length - open} done` : 'Start by adding something below';
  for (const item of items) {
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
    render(await request('/items'));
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

load();
