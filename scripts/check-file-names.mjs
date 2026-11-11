#!/usr/bin/env node
// Enforces kebab-case file names for TypeScript source files.
//
// Rules:
//   - .ts/.tsx/.mts/.cts files must be kebab-case: lower-case letters, digits
//     and dashes, e.g. `use-query.ts`, `shell-pane.tsx`.
//   - A leading underscore (or TanStack Router's `__`) is allowed for
//     convention files; dot-separated segments are allowed when each is
//     kebab-case (`vite.config.ts`, `vite-env.d.ts`).
//
// Usage: node scripts/check-file-names.mjs [--fix]

import { readdirSync, renameSync, statSync } from "node:fs";
import { basename, join } from "node:path";

const FIX = process.argv.includes("--fix");
const ROOT = join(import.meta.dirname, "..");

const IGNORED_DIRS = new Set([
  "node_modules",
  "dist",
  "target",
  ".git",
  ".vp",
  ".corepack",
  ".direnv",
  ".claude",
]);
const IGNORED_PREFIXES = ["crates/"];

const TS_RE = /\.(?:tsx?|mts|cts)$/u;
// Each dot-separated segment must itself be kebab-case.
const SEGMENT_SOURCE = String.raw`_?[a-z0-9]+(?:-[a-z0-9]+)*`;
const KEBAB_DOTTED = new RegExp(String.raw`^_{0,2}${SEGMENT_SOURCE}(?:\.${SEGMENT_SOURCE})*$`, "u");

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const rel = path.slice(ROOT.length + 1);
    if (IGNORED_PREFIXES.some((prefix) => rel.startsWith(prefix))) {
      continue;
    }
    const stat = statSync(path);
    if (stat.isDirectory()) {
      if (!IGNORED_DIRS.has(entry)) {
        yield* walk(path);
      }
    } else if (TS_RE.test(entry)) {
      yield path;
    }
  }
}

function toKebab(file) {
  return file.replace(
    /[^/]*\.(?:tsx?|mts|cts)$/u,
    (name) =>
      name
        .replace(/\.(?:tsx?|mts|cts)$/u, "")
        .replaceAll(/(?<lower>[a-z0-9])(?<upper>[A-Z])/gu, "$<lower>-$<upper>")
        .replaceAll(/[_\s]+/gu, "-")
        .toLowerCase() + name.match(/\.(?:tsx?|mts|cts)$/u)[0],
  );
}

let checked = 0;
let bad = 0;
for (const file of walk(ROOT)) {
  checked++;
  const name = basename(file).replace(TS_RE, "");
  if (KEBAB_DOTTED.test(name)) {
    continue;
  }
  bad++;
  const kebab = toKebab(file);
  if (FIX && file.endsWith(".ts") && !file.endsWith(".d.ts")) {
    console.error(`rename: ${file.slice(ROOT.length + 1)} -> ${kebab.slice(ROOT.length + 1)}`);
    renameSync(file, kebab);
  } else {
    console.error(`not kebab-case: ${file.slice(ROOT.length + 1)}`);
  }
}

if (bad > 0) {
  console.error(`\n${bad} file name(s) are not kebab-case`);
  process.exitCode = 1;
} else {
  console.log(`ok: ${checked} TypeScript file name(s) checked`);
}
