import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      preview: {
        port: parseInt(process.env.PORT || '8080'),
        host: '0.0.0.0',
      },
      plugins: [
        react(),
        tailwindcss(),
      ],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, './src'),
        }
      },
      worker: {
        format: 'es'
      },
      optimizeDeps: {
        exclude: ['onnxruntime-web']
      },
      build: {
        minify: 'esbuild',
        sourcemap: false,
        chunkSizeWarningLimit: 2500,
        modulePreload: {
          polyfill: true
        }
      }
});
