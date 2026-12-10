import { describe, expect, it } from 'vite-plus/test'

import { snippetRefusal } from '../src/runner/snippet-guard'

const js = (code: string) => snippetRefusal({ language: 'javascript', code })
const py = (code: string) => snippetRefusal({ language: 'python', code })

describe('snippetRefusal', () => {
  it('allows ordinary teaching snippets', () => {
    expect(js("console.log([10, 9, 1].sort().join(','))")).toBeUndefined()
    expect(
      js('const xs = [1, 2]\nfor (const x of xs) process.stdout.write(String(x))'),
    ).toBeUndefined()
    expect(py('print(sorted([3, 1, 2]))')).toBeUndefined()
    expect(py('from collections import Counter\nprint(Counter("aab"))')).toBeUndefined()
    expect(py('import math\nprint(math.floor(2.5))')).toBeUndefined()
  })

  it('refuses files, network, processes, environment and dynamic code', () => {
    expect(js("require('fs').writeFileSync('/tmp/x', 'x')")).toBeDefined()
    expect(js("import { exec } from 'node:child_process'")).toBeDefined()
    expect(js("const m = 'fs'; require(m)")).toBeDefined()
    expect(js('console.log(process.env.HOME)')).toBeDefined()
    expect(js("fetch('https://example.com')")).toBeDefined()
    expect(js("eval('1+1')")).toBeDefined()
    expect(py('import os\nos.remove("x")')).toBeDefined()
    expect(py('import math, subprocess')).toBeDefined()
    expect(py('from pathlib import Path')).toBeDefined()
    expect(py("open('/etc/passwd').read()")).toBeDefined()
    expect(py("__import__('os')")).toBeDefined()
    expect(py('().__class__.__bases__')).toBeDefined()
  })
})
