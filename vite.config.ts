import { defineConfig } from 'vite';
export default defineConfig({ base: './', server: { port: 5191, strictPort: true, watch: { ignored: ['**/engine-src/**', '**/shots/**'] } }, optimizeDeps: { entries: ['index.html'] }, build: { target: 'es2022' } });
