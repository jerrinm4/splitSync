import { spawnSync } from 'node:child_process'
// Builds the app for the stand-in server of these tests, away from `dist`, then runs them.
const port = process.env.INSTALLED_PORT || '4199'
const env = { ...process.env, INSTALLED_PORT: port, VITE_SUPABASE_URL: `http://127.0.0.1:${port}`, VITE_SUPABASE_PUBLISHABLE_KEY: 'demo-public-key' }
const run = (...args) => { const { status } = spawnSync(process.execPath, args, { stdio: 'inherit', env }); if (status) process.exit(status) }
run('node_modules/vite/bin/vite.js', 'build', '--outDir', 'tmp/installed', '--emptyOutDir')
run('node_modules/@playwright/test/cli.js', 'test', '-c', 'playwright.installed.config.ts', ...process.argv.slice(2))
