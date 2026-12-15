import { readFileSync } from 'node:fs'
import process from 'node:process'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite-plus'
import { defineConfig } from 'vite-plus'

import { HOME_PREPAINT_KEY, PRERENDERED_ATTRIBUTE } from './src/lib/boot-markers'
import { PALETTE_KEY, PALETTES, THEME_KEY } from './src/lib/theme'

const host = process.env.TAURI_DEV_HOST
const { version } = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8')) as {
  version: string
}

const build = `${version}+${Date.now()}`

function bootValues(): Plugin {
  const values = JSON.stringify({
    build,
    themeKey: THEME_KEY,
    paletteKey: PALETTE_KEY,
    palettes: PALETTES.map((palette) => palette.value),
    prepaintKey: HOME_PREPAINT_KEY,
    prerendered: PRERENDERED_ATTRIBUTE,
  })
  return {
    name: 'moko-boot-values',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace('__MOKO_BOOT__', () => values),
    },
  }
}

export default defineConfig(() => ({
  plugins: [tailwindcss(), react(), bootValues()],
  define: {
    'import.meta.env.MOKO_BUILD': JSON.stringify(build),
  },

  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },

  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
  },
}))
