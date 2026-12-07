import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// pnpm dev  -> http://127.0.0.1:5179 com recarga ao vivo; a API vem do painel.py (bmsm-kit) na 8790
// pnpm build -> dist/, que o painel.py serve em http://127.0.0.1:8790
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5179, proxy: { '/api': 'http://127.0.0.1:8790' } },
  build: { outDir: 'dist', emptyOutDir: true },
});
