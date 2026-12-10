import { existsSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

if (existsSync('.env')) process.loadEnvFile('.env');
const API_PORT = process.env.PORT || 3001;

export default defineConfig({
  root: 'client',
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': `http://localhost:${API_PORT}` } },
  build: { outDir: '../dist', emptyOutDir: true }
});
