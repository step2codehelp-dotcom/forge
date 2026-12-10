// All calls go to /api. In development Vite forwards them to the Express server (see vite.config.js).
async function request(path, options = {}) {
  const res = await fetch('/api' + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

export const api = {
  listItems: () => request('/items'),
  addItem: title => request('/items', { method: 'POST', body: { title } }),
  updateItem: (id, changes) => request(`/items/${id}`, { method: 'PATCH', body: changes }),
  deleteItem: id => request(`/items/${id}`, { method: 'DELETE' })
};
