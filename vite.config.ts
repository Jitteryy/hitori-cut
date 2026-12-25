import { defineConfig } from 'vite';
export default defineConfig({
  base: '/hitori-cut/',
  optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/core'] },
  worker: { format: 'es' },
  build: {
    target: 'es2022', sourcemap: false,
    rollupOptions: { input: ['index.html', 'receive-sounds.html'] },
  },
});
