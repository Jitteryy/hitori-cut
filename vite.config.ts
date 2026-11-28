import { defineConfig } from 'vite';
export default defineConfig({
  base: '/hitori-cut/',
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/core'] },
  build: { target: 'es2022', sourcemap: false },
});
