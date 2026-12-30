import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: 'auto',
      manifest: {
        name: 'F.R.I.D.A.Y — Universal Career Copilot',
        short_name: 'F.R.I.D.A.Y',
        description: 'Local-first, evidence-grounded job matcher, ATS resume studio, and career CRM.',
        theme_color: '#020617',
        background_color: '#020617',
        display: 'standalone',
        start_url: '/',
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,woff,mjs,json}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: '/index.html',
        runtimeCaching: [
          {
            urlPattern: /\/taxonomy\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'friday-taxonomy-shards',
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
          {
            urlPattern:
              /^https:\/\/(generativelanguage\.googleapis\.com|api\.groq\.com|openrouter\.ai|boards-api\.greenhouse\.io|api\.lever\.co|api\.ashbyhq\.com|.*\.recruitee\.com|apply\.workable\.com|jobicy\.com|www\.arbeitnow\.com|remotive\.com)\//,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['pdfjs-dist'],
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
});
