import { useEffect, useState } from 'react';
import { api } from './api.js';

// The sidebar's sections. Each one really changes what the page shows.
const VIEWS = [
  { id: 'all', label: 'All items', icon: 'list' },
  { id: 'open', label: 'To do', icon: 'clock' },
  { id: 'done', label: 'Done', icon: 'check-circle' }
];

/** "Added 3 days ago" from a date the API sent (ISO, or SQLite's "YYYY-MM-DD HH:MM:SS" in UTC). */
function added(value) {
  const s = String(value || '');
  const d = new Date(/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
  if (!s || isNaN(d)) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  return days < 1 ? 'Added today' : days === 1 ? 'Added yesterday' : days < 30 ? `Added ${days} days ago` : 'Added ' + d.toLocaleDateString();
}

export default function App() {
  const [items, setItems] = useState([]);
  const [title, setTitle] = useState('');
  const [view, setView] = useState('all');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [removed, setRemoved] = useState(null);   // the last deleted item, while Undo is offered

  function load() {
    setLoading(true);
    api.listItems()
      .then(list => { setItems(list); setError(''); })
      .catch(e => setError(e.message + ' Is the server running? Start it with npm run dev.'))
      .finally(() => setLoading(false));
  }
  useEffect(load, []);

  // Undo is offered for a few seconds after a delete.
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), 6000);
    return () => clearTimeout(timer);
  }, [removed]);

  async function add(e) {
    e.preventDefault();
    const text = title.trim();
    if (!text || saving) return;
    setSaving(true);
    try {
      const item = await api.addItem(text);
      setItems(list => [item, ...list]);
      setTitle('');
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggle(item) {
    try {
      const updated = await api.updateItem(item.id, { done: !item.done });
      setItems(list => list.map(i => (i.id === item.id ? updated : i)));
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(item) {
    try {
      await api.deleteItem(item.id);
      setItems(list => list.filter(i => i.id !== item.id));
      setRemoved(item);
    } catch (err) {
      setError(err.message);
    }
  }

  async function undoRemove() {
    const item = removed;
    setRemoved(null);
    try {
      let back = await api.addItem(item.title);
      if (item.done) back = await api.updateItem(back.id, { done: true });
      setItems(list => [back, ...list]);
    } catch (err) {
      setError(err.message);
    }
  }

  const open = items.filter(i => !i.done).length, done = items.length - open;
  const count = { all: items.length, open: open, done: done };
  const share = items.length ? done / items.length : 0;
  const current = VIEWS.find(v => v.id === view);
  const q = query.trim().toLowerCase();
  const shown = items.filter(i => (view === 'open' ? !i.done : view === 'done' ? i.done : true) && (!q || i.title.toLowerCase().includes(q)));
  const [emptyTitle, emptyText] = !items.length ? ['Nothing here yet', 'Add your first item above. It is saved on the server.']
    : q ? ['No matches', `Nothing matches “${query.trim()}”. Try another word.`]
    : view === 'done' ? ['Nothing done yet', 'Tick an item when you finish it and it shows up here.']
      : ['All done', 'Every item is ticked off.'];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-mark"><i className="icon icon-check" aria-hidden="true" /></span>
          My list
        </a>
        <nav className="nav" aria-label="Lists">
          <span className="nav-label">Lists</span>
          {VIEWS.map(v => (
            <button key={v.id} className={view === v.id ? 'active' : ''} aria-current={view === v.id ? 'page' : undefined} onClick={() => setView(v.id)}>
              <i className={'icon icon-' + v.icon} aria-hidden="true" />
              {v.label}
              <span className="nav-count">{count[v.id]}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span className={error ? 'dot err' : 'dot ok'} aria-hidden="true" />
          <span>{error ? 'Server not reachable' : 'Saved on the server'}</span>
        </div>
      </aside>

      <main className="main">
        <div className="page-head">
          <div>
            <h1>{current.label}</h1>
            <p className="subtitle">{loading ? 'Loading your items' : items.length ? `${open} to do · ${done} done` : 'Start by adding something below'}</p>
          </div>
          <input className="search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search items" aria-label="Search items" />
        </div>

        {error && (
          <div className="alert error" role="alert">
            <span className="grow">{error}</span>
            <button className="btn-ghost btn-sm" onClick={load}>Try again</button>
          </div>
        )}

        <div className="stats">
          <div className="stat">
            <span className="icon-chip"><i className="icon icon-list" aria-hidden="true" /></span>
            <span className="stat-label">All items</span>
            <span className="stat-value">{items.length}</span>
          </div>
          <div className="stat">
            <span className="icon-chip warn"><i className="icon icon-clock" aria-hidden="true" /></span>
            <span className="stat-label">To do</span>
            <span className="stat-value">{open}</span>
          </div>
          <div className="stat">
            <span className="icon-chip ok"><i className="icon icon-check-circle" aria-hidden="true" /></span>
            <span className="stat-label">Done</span>
            <span className="stat-value">{done}</span>
            <div className="meter" style={{ '--v': share }} role="img" aria-label={`${Math.round(share * 100)}% done`} />
          </div>
        </div>

        <section className="card" aria-label={current.label}>
          <form className="add" onSubmit={add}>
            <input value={title} onChange={e => setTitle(e.target.value)} placeholder="What needs doing?" aria-label="New item" maxLength={200} />
            <button type="submit" disabled={!title.trim() || saving}>
              <i className="icon icon-plus" aria-hidden="true" /> {saving ? 'Adding' : 'Add item'}
            </button>
          </form>

          {loading ? (
            <div className="stack" aria-label="Loading">
              {[0, 1, 2].map(n => <div key={n} className="skeleton row-skeleton" />)}
            </div>
          ) : shown.length === 0 ? (
            <div className="empty">
              <h3>{emptyTitle}</h3>
              <p>{emptyText}</p>
            </div>
          ) : (
            <ul className="list">
              {shown.map(item => (
                <li key={item.id} className={item.done ? 'done' : ''}>
                  <label className="grow">
                    <input type="checkbox" checked={item.done} onChange={() => toggle(item)} />
                    <span>{item.title}</span>
                  </label>
                  <span className="meta">{added(item.createdAt)}</span>
                  <button className="icon-btn" onClick={() => remove(item)} aria-label={'Delete ' + item.title} title="Delete">
                    <i className="icon icon-trash" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {removed && (
          <div className="toast" role="status">
            <span>Deleted “{removed.title}”</span>
            <button className="btn-ghost btn-sm" onClick={undoRemove}>Undo</button>
          </div>
        )}
      </main>
    </div>
  );
}
