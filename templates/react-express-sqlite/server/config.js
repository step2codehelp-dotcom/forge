import { existsSync } from 'node:fs';

// Settings come from environment variables. A .env file is read when it exists.
if (existsSync('.env')) process.loadEnvFile('.env');

export const PORT = Number(process.env.PORT || 3001);
export const DATABASE_FILE = process.env.DATABASE_FILE || 'data/app.db';
