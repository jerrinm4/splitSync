import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "path"
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

let outDir = ''

export default defineConfig({
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    react(),
    {
      // Without these the app shows a blank page. Stopping the build keeps the version that is already published.
      name: 'require-supabase-settings',
      apply: 'build',
      configResolved({ env }) {
        if (env.VITE_SUPABASE_URL && (env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_KEY)) return
        throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY before building. See docs/deployment.md.')
      },
    },
    { name: 'remember-out-dir', configResolved(config) { outDir = path.resolve(config.root, config.build.outDir) } },
    VitePWA({
      registerType: 'prompt',
      // Registered in src/lib/app-update.ts.
      injectRegister: false,
      includeAssets: ['icons/favicon-196.png', 'icons/apple-icon-180.png'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf}'],
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
        // Pages opened before the first install also need the saved files when the connection drops.
        clientsClaim: true,
        // Right after publishing, a file that is not there yet can come back as the home page. With a fingerprint
        // the phone refuses it, keeps the version it has and tries again later. HTML is left out because hosts may add to it.
        manifestTransforms: [async entries => ({
          manifest: await Promise.all(entries.map(async entry => /\.(js|css)$/.test(entry.url)
            ? { ...entry, integrity: `sha384-${createHash('sha384').update(await readFile(path.join(outDir, entry.url))).digest('base64')}` } : entry)),
        })],
      },
      manifest: {
        name: 'SplitSync Expense Tracker',
        short_name: 'SplitSync',
        description: 'Split expenses for trips, parties, weddings, gifts and shared homes',
        theme_color: '#8b5cf6',
        background_color: '#09090b',
        display: 'standalone',
        icons: [
          {
            src: 'icons/manifest-icon-192.maskable.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable'
          },
          {
            src: 'icons/manifest-icon-512.maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
})
