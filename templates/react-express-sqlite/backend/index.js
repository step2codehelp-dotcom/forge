import { createApp } from './app.js';
import { PORT } from './config.js';
import { openDb } from './db.js';

const app = createApp(openDb());
app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));
