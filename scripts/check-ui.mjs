import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import process from 'node:process'

import { parseSync, Visitor } from 'vite-plus'

const root = resolve(import.meta.dirname, '..')
const themePath = 'platform/ui/src/styles/globals.css'
const radiusDeclaration = /(?:^|[;{}])\s*--radius\s*:/gu
const rootRadius = /:root\s*\{[^}]*?^[ \t]*--radius\s*:\s*0\.75rem\s*;/mu
const themeRadius = /(?:^|[\s'"`])rounded-(?:sm|md|lg|xl|[234]xl)(?=[\s'"`]|$)/u
const radiusOverride = /\brounded-(?:none|\[[^\]]+\])(?![\w-])/u
const uiPackage = '@moko/ui/components/'
const nativeControls = new Set(['button', 'input', 'textarea', 'select'])
const panels = [
  'alert-dialog',
  'context-menu',
  'dialog',
  'dropdown-menu',
  'hover-card',
  'popover',
  'select',
  'tooltip',
]

function filesIn(directory, extension) {
  return readdirSync(join(root, directory), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && extension.test(entry.name))
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .toSorted()
}

function report(path, message, line = 1) {
  console.error(`${path}:${line}: ${message}`)
  process.exitCode = 1
}

function lineAt(source, offset) {
  return source.slice(0, offset).split('\n').length
}

function visit(path, handlers) {
  const source = readFileSync(join(root, path), 'utf8')
  const { program, errors } = parseSync(path, source)
  if (errors.length > 0) {
    throw new Error(`${path}: ${errors[0].message}`)
  }
  const flag = (offset, message) => report(path, message, lineAt(source, offset))
  new Visitor(handlers(source, flag)).visit(program)
}

function checkComponents() {
  for (const path of filesIn('gui/src', /\.tsx?$/u)) {
    visit(path, (_source, flag) => {
      const sharedImports = new Set()
      const sharedRenderElements = new Set()
      return {
        ImportDeclaration(node) {
          const name = node.source.value
          if (/^@base-ui\/react(?:\/|$)/u.test(name)) {
            flag(node.start, `Use @moko/ui instead of ${name}.`)
          }
          if (name.startsWith(uiPackage)) {
            for (const specifier of node.specifiers) {
              sharedImports.add(specifier.local.name)
            }
          }
        },
        JSXOpeningElement(node) {
          const tag = node.name.name
          if (sharedImports.has(tag)) {
            const render = node.attributes.find(
              (attr) => attr.type === 'JSXAttribute' && attr.name.name === 'render',
            )
            const element = render?.value?.expression
            if (element?.type === 'JSXElement') {
              sharedRenderElements.add(element.openingElement.start)
            }
          }
          if (nativeControls.has(tag) && !sharedRenderElements.has(node.start)) {
            flag(node.start, `Use an @moko/ui primitive for <${tag}>.`)
          }
        },
      }
    })
  }
}

function checkBaseRadius() {
  const theme = readFileSync(join(root, themePath), 'utf8')
  if ([...theme.matchAll(radiusDeclaration)].length !== 1 || !rootRadius.test(theme)) {
    report(themePath, 'Define --radius once, as 0.75rem in :root.')
  }

  for (const path of [...filesIn('gui/src', /\.css$/u), ...filesIn('platform/ui/src', /\.css$/u)]) {
    if (path === themePath) {
      continue
    }
    const source = readFileSync(join(root, path), 'utf8')
    for (const match of source.matchAll(radiusDeclaration)) {
      const line = lineAt(source, match.index + match[0].lastIndexOf('--radius'))
      report(path, 'Use the shared --radius.', line)
    }
  }
}

function checkPanelCorners() {
  for (const panel of panels) {
    const path = `platform/ui/src/components/${panel}.tsx`
    let found = false
    visit(path, (source, flag) => ({
      JSXOpeningElement(node) {
        const attributes = node.attributes.filter((attr) => attr.type === 'JSXAttribute')
        const slot = attributes.find((attr) => attr.name.name === 'data-slot')
        if (slot?.value?.value !== `${panel}-content`) {
          return
        }
        found = true
        const className = attributes.find((attr) => attr.name.name === 'className')
        const classes = className ? source.slice(className.start, className.end) : ''
        if (!themeRadius.test(classes) || radiusOverride.test(classes)) {
          flag(node.start, `Use a theme radius on ${panel}-content.`)
        }
      },
    }))
    if (!found) {
      report(path, `Could not find ${panel}-content.`)
    }
  }
}

switch (process.argv[2]) {
  case 'components': {
    checkComponents()
    break
  }
  case 'theme': {
    checkBaseRadius()
    checkPanelCorners()
    break
  }
  default: {
    throw new Error('Usage: node scripts/check-ui.mjs <components|theme>')
  }
}
