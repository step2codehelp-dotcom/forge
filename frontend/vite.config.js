import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Four pages: the home page ("Molten") at /, the earlier orange home page at /classic/, the app at /app/
// and the admin console at /admin/.
// In development the Vite server forwards /api to the local backend, so no CORS setup is needed.
// In production set VITE_API_URL to the backend address (for example https://forge-api.onrender.com).
export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } }
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    // The editor, Office export and in-browser compiler chunks are large, but they load only when used.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        classic: resolve(import.meta.dirname, 'classic/index.html'),
        app: resolve(import.meta.dirname, 'app/index.html'),
        admin: resolve(import.meta.dirname, 'admin/index.html')
      }
    }
  }
});
