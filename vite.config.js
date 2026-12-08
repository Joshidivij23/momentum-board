import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { loadConfigFile } from './scripts/loadConfig.mjs';
import { browserConfig } from './src/config.js';

// Fixed port: the Job Bot dashboard (../job-bot/dashboard) sends jobs to http://localhost:5173/.
export default defineConfig({
  plugins: [react()],
  // Personal settings from momentum.config.json (paths left out), read by src/config.js. Restart dev after editing.
  define: { __MOMENTUM_CONFIG__: JSON.stringify(browserConfig(loadConfigFile())) },
  // /api goes to the board server (npm run serve) so the dev board shares the same state.
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:4173' } },
});
