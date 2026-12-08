import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

const modelPrefix = 'Qwen3.5-397B-A17B-Instruct-Reasoning-Distilled-GGUF'
const versions = ['Q4_K_M', 'Q5_K_M']

const responses = new Map<string, object>([
  [
    '/auth/status',
    {
      accounts: [{ provider: 'anthropic', type: 'oauth', key: 'a', email: 'learner@example.test' }],
      reLogin: [],
      selection: { provider: 'anthropic', account: 'a', model: 'm0' },
    },
  ],
  ['/auth/providers', { providers: [] }],
  [
    '/auth/models',
    {
      providers: [
        {
          provider: 'anthropic',
          models: [
            { id: 'm0', name: 'Claude Sonnet' },
            ...versions.map((version) => ({ id: version, name: `${modelPrefix}-${version}` })),
          ],
        },
      ],
    },
  ],
  ['/projects', { projects: [] }],
  ['/chats', { chats: [] }],
])

function modelTrigger(page: Page) {
  return page.locator('.dock-composer').getByRole('button', { name: /^Model:/u })
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(globalThis, '__TAURI_INTERNALS__', {
      value: {
        invoke: () => Promise.resolve({ url: 'http://127.0.0.1:8788', token: 'test-fixture' }),
      },
    })
  })
  await page.route('http://127.0.0.1:8788/**', async (route) => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
    }
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers })
      return
    }
    const json = responses.get(new URL(request.url()).pathname)
    await route.fulfill({ status: json ? 200 : 404, headers, json: json ?? {} })
  })
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeEnabled()
})

function watchPickerTransitions(page: Page) {
  return page.evaluateHandle(() => {
    const properties: string[] = []
    document.addEventListener('transitionrun', (event) => {
      if (event.target instanceof Element && event.target.matches('.model-chip-popup')) {
        properties.push(event.propertyName)
      }
    })
    return properties
  })
}

async function openPickerWithSpace(page: Page) {
  const trigger = modelTrigger(page)
  await trigger.focus()
  await page.keyboard.down('Space')
  await expect(trigger).toHaveCSS('scale', 'none')
  await page.keyboard.up('Space')
}

test('opens and dismisses the model picker without keyboard motion', async ({ page }) => {
  const transitions = await watchPickerTransitions(page)
  await openPickerWithSpace(page)
  const picker = page.getByRole('dialog', { name: 'Choose model' })
  const search = picker.getByRole('searchbox')
  await expect(search).toBeFocused()
  expect(await picker.evaluate((element) => element.getAnimations().length)).toBe(0)
  await search.press('Escape')
  await expect(page.locator('.model-chip-popup')).toHaveCount(0)
  expect(await transitions.jsonValue()).toEqual([])
})

test('does not scale a pointer press under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const trigger = modelTrigger(page)
  await trigger.hover()
  await page.mouse.down()
  await expect(trigger).toHaveCSS('scale', 'none')
  await page.mouse.up()
  const picker = page.getByRole('dialog', { name: 'Choose model' })
  await expect(picker).toBeVisible()
  await expect(picker).not.toHaveCSS(
    'transition-property',
    /\b(?:all|transform|scale|translate|rotate)\b/u,
  )
})

async function hoverClippedSuggestion(page: Page, list: Locator) {
  const clipped = list.getByRole('option', { name: /^quiz /u })
  const rowBounds = (await clipped.boundingBox())!
  const listBounds = (await list.boundingBox())!
  const listBottom = listBounds.y + listBounds.height
  expect(rowBounds.y).toBeLessThan(listBottom)
  expect(rowBounds.y + rowBounds.height).toBeGreaterThan(listBottom)

  await page.mouse.move(rowBounds.x + 10, (rowBounds.y + listBottom) / 2)
  await expect(clipped).toHaveAttribute('aria-selected', 'true')
  expect(await list.evaluate((element) => element.scrollTop)).toBe(0)
}

test('hovers clipped suggestions without scrolling but reveals the next keyboard selection', async ({
  page,
}) => {
  await page.addStyleTag({ content: '.composer-suggestion-list { max-height: 90px }' })
  const message = page.getByRole('textbox', { name: 'Message' })
  await message.fill('$')
  const list = page.getByRole('listbox', { name: 'Study skills' })
  await hoverClippedSuggestion(page, list)
  await message.press('ArrowDown')
  const next = list.getByRole('option', { name: /^review-notes /u })
  await expect(next).toHaveAttribute('aria-selected', 'true')
  await expect(next).toBeInViewport({ ratio: 1 })
  expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
})

test('keeps distinguishing model suffixes visible in a narrow picker', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await modelTrigger(page).click()
  const picker = page.getByRole('dialog', { name: 'Choose model' })

  await Promise.all(
    versions.map(async (version) => {
      const label = picker.getByTitle(`${modelPrefix}-${version}`)
      const prefix = label.locator('.composer-name-start')
      const suffix = label.locator('.composer-name-end')
      await expect(suffix).toContainText(version)
      await expect(suffix).toBeInViewport({ ratio: 1 })
      expect(await prefix.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
        true,
      )
      expect(await suffix.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      )
    }),
  )
})

for (const width of [640, 1024, 1440, 1920]) {
  test(`matches the content column width in a ${width}px window`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    const composer = page.locator('.dock-composer')
    await expect(composer).toBeVisible()
    const contentBox = await page.getByText(/^Good (?:morning|afternoon|evening)\.$/u).boundingBox()
    const composerBox = await composer.boundingBox()
    expect(composerBox?.width).toBeCloseTo(contentBox?.width ?? 0, 0)
    expect(composerBox?.x).toBeCloseTo(contentBox?.x ?? 0, 0)
  })
}
