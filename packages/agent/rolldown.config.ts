import { join } from 'node:path'

import { defineConfig } from 'rolldown'

const AGENT_ROOT = import.meta.dirname
const SIDECAR_ENTRY = join(AGENT_ROOT, 'sidecar-entry.js')

export const SIDECAR_EXTERNAL_PACKAGES = ['mupdf', 'tesseract.js']

export const SIDECAR_RUNTIME_PACKAGES = [...SIDECAR_EXTERNAL_PACKAGES, '@tesseract.js-data/eng']

export default defineConfig({
  input: { local: SIDECAR_ENTRY },
  platform: 'node',
  external: (id) =>
    SIDECAR_EXTERNAL_PACKAGES.some((name) => id === name || id.startsWith(`${name}/`)),
  onLog: (level, log, handler) => handler(log.code === 'UNRESOLVED_IMPORT' ? 'error' : level, log),
  plugins: [
    {
      name: 'moko-sidecar-entry',
      resolveId: (id) => (id === SIDECAR_ENTRY ? id : undefined),
      load: (id) =>
        id === SIDECAR_ENTRY
          ? [
              `import { registerLazyBedrockProvider } from '@earendil-works/pi-ai/lazy-bedrock-provider'`,
              `import { registerLazyOAuthFlows } from '@earendil-works/pi-ai/lazy-oauth'`,
              `import './dist/local.js'`,
              `registerLazyBedrockProvider()`,
              `registerLazyOAuthFlows()`,
            ].join('\n')
          : undefined,
    },
  ],
  output: {
    dir: join(AGENT_ROOT, 'dist/sidecar'),
    format: 'esm',
    entryFileNames: '[name].js',
    chunkFileNames: 'chunks/[name]-[hash].js',
  },
})
