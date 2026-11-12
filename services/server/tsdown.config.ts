import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    index: './src/index.ts',
    local: './src/local.ts',
  },
  format: 'esm',
  outDir: './dist',
  clean: true,
  deps: {
    alwaysBundle: [/@moko\/.*/u],
    neverBundle: ['cloudflare:workers'],
  },
})
