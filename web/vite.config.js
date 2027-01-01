import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// While developing, the website runs on its own port and passes API calls to the server (npm run dev in server/).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': process.env.API_URL ?? 'http://localhost:3000' } },
  test: { environment: 'jsdom', setupFiles: './test/setup.js', restoreMocks: true, unstubGlobals: true },
});
