import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';

export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      targets: [{ src: 'node_modules/pdfjs-dist/{cmaps,standard_fonts,wasm,iccs,LICENSE}', dest: 'assets/pdf' }],
    }),
  ],
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        assetFileNames(asset) {
          // Keep the module worker's JavaScript MIME type in native WebViews.
          if (asset.names.includes('pdf.worker.min.mjs')) return 'assets/[name]-[hash].js';
          return 'assets/[name]-[hash][extname]';
        },
        manualChunks(id) {
          if (id.includes('/@ionic/') || id.includes('/ionicons/')) return 'ionic';
        },
      },
    },
  },
});
