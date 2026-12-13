// Talks to the FastAPI backend under /api.
const $ = id => document.getElementById(id);

async function request(path, options = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.detail) || `Request failed (${res.status})`);
  return data;
}

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

function render(items) {
  const list = $('items');
  list.innerHTML = '';
  $('empty').hidden = items.length > 0;
  for (const item of items) {
    const li = document.createElement('li');
    li.className = item.done ? 'done' : '';
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = item.done;
    box.addEventListener('change', async () => {
      await request(`/items/${item.id}`, { method: 'PATCH', body: { done: box.checked } });
      load();
    });
    const span = document.createElement('span');
    span.textContent = item.title;
    label.append(box, span);
    const del = document.createElement('button');
    del.className = 'btn-ghost btn-sm';
    del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      await request(`/items/${item.id}`, { method: 'DELETE' });
      load();
    });
    li.append(label, del);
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

$('addForm').addEventListener('submit', async e => {
  e.preventDefault();
  const title = $('title').value.trim();
  if (!title) return;
  try {
    await request('/items', { method: 'POST', body: { title } });
    $('title').value = '';
    load();
  } catch (err) {
    showError(err.message);
  }
});

load();
