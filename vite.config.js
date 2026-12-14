import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// base './' keeps every asset path relative, so the build works on any
// GitHub Pages project URL (https://<user>.github.io/<repo>/) without changes.
// Routing uses the URL hash (#/join, #/admin ...), so deep links never 404.
// Tailwind CSS v4 and the `@/` alias are there for the Liquid Glass components
// (src/components/liquid-glass), which need both.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.js'],
  },
});
