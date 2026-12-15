import { createRequire } from 'node:module'
import { join } from 'node:path'

import { defineConfig } from 'vite-plus'

const here = import.meta.dirname
const repo = join(here, '..', '..')
const gui = join(repo, 'gui')
const fromUi = createRequire(join(repo, 'platform', 'ui', 'package.json'))

export default defineConfig({
  root: gui,
  resolve: {
    dedupe: ['react', 'react-dom', '@testing-library/react', '@tanstack/react-router'],
    alias: { 'react-markdown': fromUi.resolve('react-markdown') },
  },
  test: {
    environment: 'jsdom',
    dir: here,
    include: ['stream.probe.tsx'],
    testTimeout: 300_000,
  },
})
