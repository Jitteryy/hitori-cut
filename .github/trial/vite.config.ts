// Chrome on Linux has no AAC encoder. Only in trial builds Mediabunny gets one from its own extension; the sources of the site stay as they are.
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import site from '../../vite.config';
const SHIM = '\0mediabunny-with-aac';
const aac = (): Plugin => ({
  name: 'aac', enforce: 'pre',
  resolveId(id, from) { return id === 'mediabunny' && from && from !== SHIM && !from.includes('aac-encoder') ? SHIM : null; },
  load(id) { return id === SHIM ? `export * from 'mediabunny'; import { registerAacEncoder } from '@mediabunny/aac-encoder'; registerAacEncoder();` : null; },
});
export default mergeConfig(site, defineConfig({ root: process.cwd(), plugins: [aac()], worker: { plugins: () => [aac()] } }));
