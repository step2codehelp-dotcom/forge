import { useEffect, useState } from 'react';
import { api } from './api.js';

export default function App() {
  const [items, setItems] = useState([]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.listItems()
      .then(setItems)
      .catch(e => setError(e.message + ' Is the server running? Start it with npm run dev.'))
      .finally(() => setLoading(false));
  }, []);

  async function add(e) {
    e.preventDefault();
    const text = title.trim();
    if (!text) return;
    try {
      const item = await api.addItem(text);
      setItems([item, ...items]);
      setTitle('');
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggle(item) {
    const updated = await api.updateItem(item.id, { done: !item.done });
    setItems(items.map(i => (i.id === item.id ? updated : i)));
  }

  async function remove(item) {
    await api.deleteItem(item.id);
    setItems(items.filter(i => i.id !== item.id));
  }

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>My list</h1>
          <p>{loading ? 'Loading…' : items.length === 1 ? '1 item' : `${items.length} items`}</p>
        </div>
      </header>

      {error && <div className="alert error" role="alert">{error}</div>}

      <form className="card add" onSubmit={add}>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Add an item" aria-label="New item" />
        <button type="submit">Add</button>
      </form>

      {loading ? <div className="spinner" aria-label="Loading" /> : items.length === 0 ? (
        <div className="empty">
          <h3>Nothing here yet</h3>
          <p>Add your first item above.</p>
        </div>
      ) : (
        <ul className="list">
          {items.map(item => (
            <li key={item.id} className={item.done ? 'done' : ''}>
              <label>
                <input type="checkbox" checked={item.done} onChange={() => toggle(item)} />
                <span>{item.title}</span>
              </label>
              <button className="btn-ghost btn-sm" onClick={() => remove(item)} aria-label={'Delete ' + item.title}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
