import { defineConfig } from 'vite';
export default defineConfig({
  base: '/hitori-cut/',
  optimizeDeps: { include: ['vosk-browser'], exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/core'] },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: false },
});
