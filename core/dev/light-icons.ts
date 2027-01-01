import { readFileSync } from 'fs'
import { createRequire } from 'module'
import { join } from 'path'
import type { Plugin } from 'vite'
import { installedPackage } from '../utils/installed-package'

const PREFIX = '\0fluxstack-icons/'
const IMPORT = /\bimport\s*\{([^}]*)\}\s*from\s*(['"])react-icons\/(\w+)\2/g

/**
 * Cada pasta do react-icons é um arquivo de quase 2 MB, lido inteiro para usar três ícones: no dev isso custava meio
 * segundo da primeira página. Aqui só os ícones pedidos são carregados; no build o empacotador já faz isso.
 */
export function lightIconsPlugin(root: string): Plugin {
  const files = new Map<string, string>()
  const icons = installedPackage('react-icons', root) ?? join(root, 'node_modules/react-icons')

  function iconSource(set: string, names: string[]): string | null {
    const text = files.get(set) ?? readFileSync(join(icons, set, 'index.mjs'), 'utf8')
    files.set(set, text)
    const found = names.map((name) => text.match(new RegExp(`^export function ${name} [\\s\\S]*?^};?$`, 'm'))?.[0])
    return found.includes(undefined) ? null : ["import { GenIcon } from 'react-icons/lib'", ...found].join('\n')
  }

  const installed = () => {
    try {
      return Boolean(createRequire(join(root, 'package.json')).resolve('react-icons/lib'))
    } catch {
      return false
    }
  }

  return {
    name: 'fluxstack:light-icons',
    apply: 'serve',
    enforce: 'pre',
    config: () => (installed() ? { optimizeDeps: { include: ['react-icons/lib'], exclude: ['react-icons'] } } : {}),
    transform(code, id) {
      if (!/\.[jt]sx(?:\?|$)/.test(id) || !code.includes('react-icons/')) return null
      return {
        code: code.replace(IMPORT, (statement, list: string, quote: string, set: string) => {
          const names = list.split(',').flatMap((item) => item.trim().split(/\s+as\s+/)[0] || [])
          const simple = names.every((name) => /^\w+$/.test(name)) && iconSource(set, names) !== null
          return simple
            ? `import {${list}} from ${quote}${PREFIX.slice(1)}${set}/${names.join('+')}${quote}`
            : statement
        }),
        map: null,
      }
    },
    resolveId: (id) => (id.startsWith(PREFIX.slice(1)) ? `\0${id}` : null),
    load(id) {
      if (!id.startsWith(PREFIX)) return null
      const [set = '', names = ''] = id.slice(PREFIX.length).split('/')
      return iconSource(set, names.split('+'))
    },
  }
}
