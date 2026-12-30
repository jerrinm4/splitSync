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
      // The service worker is src/sw.ts. The list of files to save is put in while building.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      injectManifest: {
        rollupFormat: 'iife',
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf}'],
        // Only the install screen shows these.
        globIgnores: ['screenshots/**', 'icons/mstile-*', 'icons/manifest-*'],
        // Right after publishing, a file that is not there yet can come back as the home page. With a fingerprint
        // the phone refuses it, keeps the version it has and tries again later. HTML is left out because hosts may add to it.
        manifestTransforms: [async entries => ({
          manifest: await Promise.all(entries.map(async entry => /\.(js|css)$/.test(entry.url)
            ? { ...entry, integrity: `sha384-${createHash('sha384').update(await readFile(path.join(outDir, entry.url))).digest('base64')}` } : entry)),
        })],
      },
      manifest: {
        // Phones know the installed app by this. Another value would install a second one next to it.
        id: '/',
        name: 'SplitSync',
        short_name: 'SplitSync',
        description: 'Split expenses for trips, parties, weddings, gifts and shared homes',
        lang: 'en',
        categories: ['finance', 'travel', 'lifestyle'],
        theme_color: '#100f15',
        background_color: '#100f15',
        display: 'standalone',
        // Phones cut the maskable ones into their own shape; the others already have round corners.
        icons: [192, 512].flatMap(size => [
          { src: `icons/manifest-icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'any' as const },
          { src: `icons/manifest-icon-${size}.maskable.png`, sizes: `${size}x${size}`, type: 'image/png', purpose: 'maskable' as const },
        ]),
        shortcuts: [{ name: 'Add expense', url: '/trips?add=expense', description: 'Add an expense to the last event', icons: [{ src: 'icons/manifest-icon-192.png', sizes: '192x192', type: 'image/png' }] }],
        screenshots: [
          { src: 'screenshots/home.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'Who owes what, at a glance' },
          { src: 'screenshots/expenses.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'Every expense, by day' },
          { src: 'screenshots/add-expense.png', sizes: '780x1688', type: 'image/png', form_factor: 'narrow', label: 'Add an expense, also offline' },
          { src: 'screenshots/desktop.png', sizes: '1440x900', type: 'image/png', form_factor: 'wide', label: 'Everything on one page' },
        ],
      }
    })
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
})
