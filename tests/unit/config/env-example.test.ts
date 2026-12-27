import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
/** Lidas por plugins do npm: crypto-auth e csrf-protection. */
const PLUGIN_VARIABLE = /^(CRYPTO_AUTH|CSRF)_/
const sources = ['config', 'core', 'app', '../fluxstack-live/packages']
  .flatMap((dir) => {
    try {
      return readdirSync(join(root, dir), { recursive: true, encoding: 'utf-8' })
        .filter((file) => /\.tsx?$/.test(file) && !/node_modules|dist|__tests__/.test(file))
        .map((file) => readFileSync(join(root, dir, file), 'utf-8'))
    } catch {
      return []
    }
  })
  .concat(readFileSync(join(root, 'vite.config.ts'), 'utf-8'))
  .join('\n')

describe('.env.example', () => {
  it('só tem variáveis que alguém lê', () => {
    const names = [...readFileSync(join(root, '.env.example'), 'utf-8').matchAll(/^#? ?([A-Z][A-Z0-9_]+)=/gm)]
    expect(names.length).toBeGreaterThan(10)
    const unread = names
      .map(([, name]) => name)
      .filter((name = '') => !PLUGIN_VARIABLE.test(name) && !new RegExp(`\\b${name}\\b`).test(sources))
    expect(unread).toEqual([])
  })
})
