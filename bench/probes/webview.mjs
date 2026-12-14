import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize } from 'node:path'

import { buildGui, GUI, median } from '../lib.mjs'

const SIDECAR = 'http://127.0.0.1:8788'
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
}

const RESPONSES = new Map([
  [
    '/auth/status',
    {
      accounts: [{ provider: 'anthropic', type: 'oauth', key: 'a', email: 'learner@example.test' }],
      reLogin: [],
      selection: { provider: 'anthropic', account: 'a', model: 'm0' },
    },
  ],
  ['/auth/providers', { providers: [] }],
  ['/auth/models', { providers: [{ provider: 'anthropic', models: [{ id: 'm0', name: 'M0' }] }] }],
  ['/projects', { projects: [] }],
  ['/chats', { chats: [] }],
])

function serve(root) {
  const server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname))
    const file = join(root, path)
    const asset = file.startsWith(root) && extname(file) !== '' && existsSync(file)
    const resolved = asset ? file : join(root, 'index.html')
    response.writeHead(200, {
      'content-type': TYPES[extname(resolved)] ?? 'application/octet-stream',
    })
    response.end(readFileSync(resolved))
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

function loadPlaywright() {
  const require = createRequire(join(GUI, 'package.json'))
  const { chromium } = require('@playwright/test')
  const executable = chromium.executablePath()
  return existsSync(executable) ? chromium : { missing: executable }
}

async function fakeSidecar(page) {
  await page.addInitScript((url) => {
    Object.defineProperty(globalThis, '__TAURI_INTERNALS__', {
      value: { invoke: () => Promise.resolve({ url, token: 'bench' }) },
    })
  }, SIDECAR)
  await page.route(`${SIDECAR}/**`, async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers })
      return
    }
    const json = RESPONSES.get(new URL(route.request().url()).pathname)
    await route.fulfill({ status: json ? 200 : 404, headers, json: json ?? {} })
  })
}

async function loadOnce(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await fakeSidecar(page)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  await page.goto(url, { waitUntil: 'commit' })
  const ready = await page.waitForFunction(
    () => {
      const box = document.querySelector('textarea[aria-label="Message"]')
      return box !== null && !box.disabled && performance.now()
    },
    undefined,
    { polling: 'raf', timeout: 30_000 },
  )
  const readyMs = await ready.jsonValue()
  const fcp = await page.evaluate(
    () =>
      new Promise((resolve) => {
        new PerformanceObserver((list) => {
          const [entry] = list.getEntriesByName('first-contentful-paint')
          if (entry !== undefined) {
            resolve(entry.startTime)
          }
        }).observe({ type: 'paint', buffered: true })
        setTimeout(() => resolve(-1), 5000)
      }),
  )
  const { metrics } = await cdp.send('Performance.getMetrics')
  const metric = (name) => metrics.find((entry) => entry.name === name)?.value ?? 0
  await context.close()
  return {
    fcp,
    readyMs,
    scriptMs: metric('ScriptDuration') * 1000,
    taskMs: metric('TaskDuration') * 1000,
    heap: metric('JSHeapUsedSize'),
  }
}

async function webview({ runs }) {
  const chromium = loadPlaywright()
  if (chromium.missing !== undefined) {
    return {
      skipped: `Playwright Chromium not installed (${chromium.missing}); install it with \`pnpm --dir gui exec playwright install chromium\` (~170 MB download)`,
    }
  }
  const { outDir } = await buildGui()
  const server = await serve(outDir)
  const url = `http://127.0.0.1:${server.address().port}/`
  const browser = await chromium.launch()
  const samples = []
  try {
    await loadOnce(browser, url)
    for (let index = 0; index < runs; index++) {
      samples.push(await loadOnce(browser, url))
    }
  } finally {
    await browser.close()
    server.close()
  }
  const pick = (field) => median(samples.map((sample) => sample[field]))
  return {
    metrics: [
      { id: 'webview.fcp', value: pick('fcp'), unit: 'ms', kind: 'time' },
      { id: 'webview.home-ready', value: pick('readyMs'), unit: 'ms', kind: 'time' },
      { id: 'webview.script', value: pick('scriptMs'), unit: 'ms', kind: 'time' },
      { id: 'webview.task', value: pick('taskMs'), unit: 'ms', kind: 'time' },
      { id: 'webview.heap', value: pick('heap'), unit: 'B', kind: 'time' },
    ],
    notes: [
      `headless Chromium (not WebKitGTK/WKWebView, so absolute numbers differ from the app); production build over local HTTP, sidecar faked; median of ${runs} cold contexts after one warm-up`,
    ],
  }
}

export { webview }
