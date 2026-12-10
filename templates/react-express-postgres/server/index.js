import { createApp } from './app.js';
import { PORT } from './config.js';
import { migrate, openDb } from './db.js';

const db = openDb();
try {
  await migrate(db);
} catch (e) {
  console.error('Could not reach Postgres. Start it with: docker compose up -d');
  console.error(e.message);
}
createApp(db).listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));
