import { defineConfig } from 'vite';

export default defineConfig({
  oxc: {
    jsx: { runtime: 'automatic', importSource: 'preact' },
  },
  server: {
    port: 5317,
    strictPort: true,
  },
  preview: {
    port: 5318,
  },
});
