import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { extname, join, normalize } from 'node:path'

import { buildGui, GUI, median } from '../lib.mjs'
import { RESPONSES } from './webview-fixture.mjs'

const SIDECAR = 'http://127.0.0.1:8788'
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
}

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

const GPU_ARGS = ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=gl']
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render/iu
const PREPAINT_KEYS = ['moko.home-prepaint', 'moko:shell']
const PREPAINT_WAIT_MS = 5000

function ignore() {}

async function fakeSidecar(page, unrouted) {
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
    const path = new URL(route.request().url()).pathname
    const json = RESPONSES.get(path)
    if (json === undefined) {
      unrouted.add(`${route.request().method()} ${path}`)
    }
    await route.fulfill({ status: json ? 200 : 404, headers, json: json ?? {} })
  })
}
function watchReady() {
  let fired = false
  let prepainted = false
  const check = () => {
    prepainted ||= 'prerendered' in document.documentElement.dataset
    const box = document.querySelector('textarea[aria-label="Message"]')
    if (
      fired ||
      box === null ||
      box.disabled ||
      'prerendered' in document.documentElement.dataset
    ) {
      return
    }
    fired = true
    observer.disconnect()
    globalThis.benchReady(performance.now(), prepainted)
  }
  const observer = new MutationObserver(check)
  observer.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['disabled', 'data-prerendered'],
  })
}

function readFcp(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const [buffered] = performance.getEntriesByName('first-contentful-paint')
        if (buffered !== undefined) {
          resolve(buffered.startTime)
          return
        }
        new PerformanceObserver((list) => {
          const [entry] = list.getEntriesByName('first-contentful-paint')
          if (entry !== undefined) {
            resolve(entry.startTime)
          }
        }).observe({ type: 'paint', buffered: true })
        setTimeout(() => resolve(-1), 5000)
      }),
  )
}

function hasPrepaint(page) {
  return page.evaluate(
    (prefixes) =>
      Object.keys(localStorage).some((key) => prefixes.some((prefix) => key.startsWith(prefix))),
    PREPAINT_KEYS,
  )
}

async function waitForPrepaint(page) {
  const deadline = performance.now() + PREPAINT_WAIT_MS
  while (performance.now() < deadline) {
    if (await hasPrepaint(page)) {
      return true
    }
    await page.waitForTimeout(100)
  }
  return false
}
async function loadOnce(browser, url, unrouted) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await fakeSidecar(page, unrouted)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  let onReady = ignore
  await page.exposeBinding('benchReady', async (_source, readyMs, prepainted) => {
    const { metrics } = await cdp.send('Performance.getMetrics')
    onReady({ readyMs, prepainted, metrics })
  })
  await page.addInitScript(watchReady)
  const navigate = async (go) => {
    const ready = new Promise((resolve, reject) => {
      onReady = resolve
      setTimeout(() => reject(new Error('home composer not ready after 30 s')), 30_000).unref()
    })
    await go()
    const sample = await ready
    onReady = ignore
    return { ...sample, fcp: await readFcp(page) }
  }
  try {
    const cold = await navigate(() => page.goto(url, { waitUntil: 'commit' }))
    const metric = (name) => cold.metrics.find((entry) => entry.name === name)?.value ?? 0
    const sample = {
      fcp: cold.fcp,
      readyMs: cold.readyMs,
      scriptMs: metric('ScriptDuration') * 1000,
      taskMs: metric('TaskDuration') * 1000,
      heap: metric('JSHeapUsedSize'),
      saved: await waitForPrepaint(page),
    }
    if (sample.saved) {
      const warm = await navigate(() => page.reload({ waitUntil: 'commit' }))
      sample.prepaint = warm.prepainted ? { fcp: warm.fcp, readyMs: warm.readyMs } : undefined
    }
    return sample
  } finally {
    await context.close()
  }
}

async function webglRenderer(browser) {
  const page = await browser.newPage()
  try {
    return await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl')
      if (gl === null) {
        return 'no WebGL'
      }
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
    })
  } finally {
    await page.close()
  }
}
async function launch(chromium) {
  const failure = await chromium
    .launch({ args: GPU_ARGS })
    .then(async (browser) => {
      const renderer = await webglRenderer(browser)
      if (!SOFTWARE_RENDERER.test(renderer) && renderer !== 'no WebGL') {
        return { browser, renderer }
      }
      await browser.close()
      return `GPU launch gave a software renderer (${renderer})`
    })
    .catch(
      (error) =>
        `GPU launch failed (${error instanceof Error ? error.message.split('\n')[0] : error})`,
    )
  if (typeof failure !== 'string') {
    return { ...failure, note: `WebGL renderer: ${failure.renderer} (GPU flags)` }
  }
  const browser = await chromium.launch()
  const renderer = await webglRenderer(browser)
  return {
    browser,
    renderer,
    note: `WebGL renderer: ${renderer} (default launch; ${failure}), so not comparable with GPU runs`,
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
  const { browser, note } = await launch(chromium)
  const unrouted = new Set()
  const samples = []
  try {
    await loadOnce(browser, url, unrouted)
    for (let index = 0; index < runs; index++) {
      samples.push(await loadOnce(browser, url, unrouted))
    }
  } finally {
    await browser.close()
    server.close()
  }
  const pick = (field) => median(samples.map((sample) => sample[field]))
  const prepainted = samples.filter((sample) => sample.prepaint !== undefined)
  const pickPrepaint = (field) => median(prepainted.map((sample) => sample.prepaint[field]))
  const notes = [
    `headless Chromium (not WebKitGTK/WKWebView, so absolute numbers differ from the app); production build over local HTTP, sidecar faked with ${RESPONSES.get('/chats').chats.length} chats and ${RESPONSES.get('/projects').projects.length} project; median of ${runs} cold contexts after one warm-up; script/task/heap sampled at home-ready`,
    note,
  ]
  const metrics = [
    { id: 'webview.fcp', value: pick('fcp'), unit: 'ms', kind: 'time' },
    { id: 'webview.home-ready', value: pick('readyMs'), unit: 'ms', kind: 'time' },
    { id: 'webview.script', value: pick('scriptMs'), unit: 'ms', kind: 'time' },
    { id: 'webview.task', value: pick('taskMs'), unit: 'ms', kind: 'time' },
    { id: 'webview.heap', value: pick('heap'), unit: 'B', kind: 'time' },
  ]
  if (prepainted.length === runs) {
    metrics.push(
      { id: 'webview.prepaint.fcp', value: pickPrepaint('fcp'), unit: 'ms', kind: 'time' },
      {
        id: 'webview.prepaint.home-ready',
        value: pickPrepaint('readyMs'),
        unit: 'ms',
        kind: 'time',
      },
    )
    notes.push('prepaint.*: reload of the same context after the app saved its pre-painted home')
  } else {
    notes.push(
      `prepaint.* skipped: in ${runs} runs the app saved a ${PREPAINT_KEYS.join(' / ')} key within ${PREPAINT_WAIT_MS / 1000} s ${samples.filter((sample) => sample.saved).length} times and the reload painted from it (data-prerendered set) ${prepainted.length} times`,
    )
  }
  if (unrouted.size > 0) {
    notes.push(`fake sidecar had no route for: ${[...unrouted].join(', ')}`)
  }
  return { metrics, notes }
}

export { webview }
