// Draws every icon and start screen from public/icons/logo.svg. Run "pnpm icons" after changing the logo.
import { chromium } from '@playwright/test'
import { readdir, readFile } from 'node:fs/promises'

const dir = 'public/icons'
const logo = `data:image/svg+xml;base64,${(await readFile(`${dir}/logo.svg`)).toString('base64')}`
// The dark background of the app, so nothing flashes between the start screen and the first page.
const BACKGROUND = '#100f15'

const square = (radius = 0) => `<img src="${logo}" style="display:block;width:100vw;height:100vh;border-radius:${radius}%">`
const wide = `<div style="height:100vh;display:grid;place-items:center;background:linear-gradient(135deg,#7f5cf5,#4a1fb0)"><img src="${logo}" style="height:100vh;-webkit-mask:radial-gradient(#000 50%,transparent 70%)"></div>`
const start = `<div style="height:100vh;background:${BACKGROUND};color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4vmin;font:800 8vmin/1.2 'Segoe UI',system-ui,sans-serif;letter-spacing:-.02em"><img src="${logo}" style="width:26vmin;border-radius:24%">SplitSync</div>`

const pictures = [
  ['apple-icon-180.png', 180, 180, square()],
  ['manifest-icon-192.maskable.png', 192, 192, square()],
  ['manifest-icon-512.maskable.png', 512, 512, square()],
  ['manifest-icon-192.png', 192, 192, square(24)],
  ['manifest-icon-512.png', 512, 512, square(24)],
  ['favicon-196.png', 196, 196, square(24)],
  ['mstile-icon-128.png', 128, 128, square()],
  ['mstile-icon-270.png', 270, 270, square()],
  ['mstile-icon-558.png', 558, 558, square()],
  ['mstile-icon-558-270.png', 558, 270, wide],
  // iPhones pick the start screen with the exact size of their screen, which is in the name of each file.
  ...(await readdir(dir)).flatMap(name => {
    const size = name.match(/^apple-splash-(\d+)-(\d+)\.jpg$/)
    return size ? [[name, Number(size[1]), Number(size[2]), start]] : []
  }),
]

const browser = await chromium.launch()
const page = await browser.newPage()
for (const [name, width, height, html] of pictures) {
  await page.setViewportSize({ width, height })
  await page.setContent(`<body style="margin:0;background:transparent;overflow:hidden">${html}</body>`)
  await page.locator('img').evaluate(image => image.decode())
  await page.screenshot({ path: `${dir}/${name}`, ...(name.endsWith('.jpg') ? { type: 'jpeg', quality: 85 } : { omitBackground: true }) })
}
await browser.close()
console.log(`${pictures.length} pictures written to ${dir}`)
