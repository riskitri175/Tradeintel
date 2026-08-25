import { defineConfig } from 'vite';
import { resolve } from 'path';

// Build terpisah untuk content script (REQ-3.1):
// MV3 content script harus berupa classic script (bukan ESM), sedangkan build
// utama mengekstrak modul bersama ke chunk terpisah. Config ini mem-bundle
// seluruh dependency content script ke satu file IIFE `dist/content.js`.
export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: { content: resolve(__dirname, 'src/content/contentScript.ts') },
      output: {
        format: 'iife',
        entryFileNames: 'content.js',
        assetFileNames: 'assets/content-[hash].[ext]',
      },
    },
  },
});
