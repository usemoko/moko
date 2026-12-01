import { defineConfig } from 'vite-plus'

export default defineConfig({
  lint: {
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: { 'vite-plus/prefer-vite-plus-imports': 'error' },
    ignorePatterns: ['node_modules/**', '**/node_modules/**'],
    options: {
      typeAware: false,
      typeCheck: false,
    },
  },
  fmt: {
    ignorePatterns: ['node_modules/**', '**/node_modules/**'],
    singleQuote: true,
    semi: false,
    printWidth: 100,
    trailingComma: 'all',
    insertFinalNewline: true,
    sortImports: true,
    sortPackageJson: true,
  },
  staged: {
    '*.{js,ts,jsx,tsx,vue,svelte,json,jsonc,css,md}': 'vp check --fix',
  },

  run: {
    cache: true,
    tasks: {
      dev: {
        command:
          "pnpm run dev:agent & agent_pid=$!; trap 'kill $agent_pid 2>/dev/null' EXIT INT TERM; pnpm run dev:gui",
        cache: false,
      },
    },
  },
  // Keep vitest from descending into nix flake inputs and agent cache.
  test: {
    exclude: [
      '**/node_modules/**',
      '**/.direnv/**',
      '**/.vp/**',
      '**/.corepack/**',
      '**/.agents/**',
    ],
  },
})
