import type { ToolchainLanguage } from '@moko/agent-contract/execution-setup'

const JS_MODULES =
  'fs|fs/promises|net|http|https|http2|tls|dgram|dns|child_process|cluster|worker_threads|os|vm|inspector|module|process|v8'

const JS_PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`require\s*\(\s*['"\x60](?:node:)?(?:${JS_MODULES})['"\x60]`, 'u'),
  new RegExp(String.raw`from\s*['"](?:node:)?(?:${JS_MODULES})['"]`, 'u'),
  new RegExp(String.raw`import\s*\(\s*['"\x60](?:node:)?(?:${JS_MODULES})['"\x60]`, 'u'),
  /\brequire\s*\(\s*[^'"`\s]/u,
  /\bimport\s*\(\s*[^'"`\s]/u,
  /\bprocess\s*\.\s*(?:env|binding|dlopen|kill|chdir|getBuiltinModule)\b/u,
  /\b(?:fetch|WebSocket|eval|Function)\s*\(/u,
  /\bnew\s+Function\b/u,
]

const PY_MODULES =
  'os|subprocess|socket|shutil|pathlib|glob|io|urllib|http|requests|ctypes|multiprocessing|threading|importlib|builtins|signal|pty|tempfile|pickle|marshal|code|runpy'

const PY_PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`^\s*import\s+(?:[\w.]+\s*,\s*)*(?:${PY_MODULES})\b`, 'mu'),
  new RegExp(String.raw`^\s*from\s+(?:${PY_MODULES})\b`, 'mu'),
  /\b(?:__import__|eval|exec|compile|open|breakpoint|globals)\s*\(/u,
  /\bsys\s*\.\s*(?:modules|path|meta_path|_getframe|settrace|setprofile|addaudithook)\b/u,
  /__(?:builtins|subclasses|globals|code|class|bases|mro)__/u,
]

function snippetRefusal(snippet: {
  language: ToolchainLanguage
  code: string
}): string | undefined {
  const patterns = snippet.language === 'javascript' ? JS_PATTERNS : PY_PATTERNS
  if (!patterns.some((pattern) => pattern.test(snippet.code))) return undefined
  return 'Prediction snippets must not use files, the network, processes, environment variables or dynamic code. Write a self-contained snippet that only computes and prints.'
}

export { snippetRefusal }
