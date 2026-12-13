import { useEffect, useState } from 'react';
import { api } from './api.js';

const FILTERS = [['all', 'All'], ['open', 'To do'], ['done', 'Done']];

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
  const [filter, setFilter] = useState('all');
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

  const open = items.filter(i => !i.done).length;
  const count = { all: items.length, open: open, done: items.length - open };
  const q = query.trim().toLowerCase();
  const shown = items.filter(i => (filter === 'open' ? !i.done : filter === 'done' ? i.done : true) && (!q || i.title.toLowerCase().includes(q)));
  const [emptyTitle, emptyText] = !items.length ? ['Nothing here yet', 'Add your first item above. It is saved on the server.']
    : q ? ['No matches', `Nothing matches “${query.trim()}”. Try another word.`]
    : filter === 'done' ? ['Nothing done yet', 'Tick an item when you finish it and it shows up here.']
      : ['All done', 'Every item is ticked off.'];

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>My list</h1>
          <p>{loading ? 'Loading your items' : items.length ? `${open} to do · ${items.length - open} done` : 'Start by adding something below'}</p>
        </div>
      </header>

      {error && (
        <div className="alert error" role="alert">
          <span className="grow">{error}</span>
          <button className="btn-ghost btn-sm" onClick={load}>Try again</button>
        </div>
      )}

      <form className="card add" onSubmit={add}>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="What needs doing?" aria-label="New item" maxLength={200} />
        <button type="submit" disabled={!title.trim() || saving}>
          <i className="icon icon-plus" aria-hidden="true" /> {saving ? 'Adding' : 'Add item'}
        </button>
      </form>

      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Show">
          {FILTERS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={filter === id} className={filter === id ? 'active' : ''} onClick={() => setFilter(id)}>
              {label} <span className="meta">{count[id]}</span>
            </button>
          ))}
        </div>
        <input className="search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" aria-label="Search items" />
      </div>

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

      {removed && (
        <div className="toast" role="status">
          <span>Deleted “{removed.title}”</span>
          <button className="btn-ghost btn-sm" onClick={undoRemove}>Undo</button>
        </div>
      )}
    </div>
  );
}
