import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(process.cwd(), '.')
    }
  },
  build: {
    outDir: 'dist-worker-smoke',
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(process.cwd(), 'tests/worker-browser.html')
    }
  }
});
