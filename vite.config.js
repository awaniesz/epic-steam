import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import steamLibraryHandler from './api/steam-library.js';
import steamDetailsHandler from './api/steam-details.js';
import steamSearchHandler from './api/steam-search.js';

/**
 * Plugin middleware agar endpoint serverless /api/* berjalan juga saat `npm run dev`
 * secara lokal tanpa harus menjalankan `vercel dev`.
 */
function localApiPlugin() {
  return {
    name: 'local-vercel-api-middleware',
    configureServer(server) {
      server.middlewares.use('/api/steam-library', (req, res, next) => {
        Promise.resolve(steamLibraryHandler(req, res)).catch(next);
      });
      server.middlewares.use('/api/steam-details', (req, res, next) => {
        Promise.resolve(steamDetailsHandler(req, res)).catch(next);
      });
      server.middlewares.use('/api/steam-search', (req, res, next) => {
        Promise.resolve(steamSearchHandler(req, res)).catch(next);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApiPlugin()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});