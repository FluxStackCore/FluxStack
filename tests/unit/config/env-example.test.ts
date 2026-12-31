import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
/** Lidas pelo plugin csrf-protection, do npm. */
const PLUGIN_VARIABLE = /^CSRF_/
const sources = ['config', 'core', 'app', '../fluxstack-live/packages']
  .flatMap((dir) => {
    try {
      return (
        readdirSync(join(root, dir), { recursive: true, encoding: 'utf-8' })
          // removed-variables.ts cita as que ninguém mais lê.
          .filter((file) => /\.tsx?$/.test(file) && !/node_modules|dist|__tests__|removed-variables/.test(file))
          .map((file) => readFileSync(join(root, dir, file), 'utf-8'))
      )
    } catch {
      return []
    }
  })
  .concat(readFileSync(join(root, 'vite.config.ts'), 'utf-8'))
  .join('\n')

const isRead = (name: string) => PLUGIN_VARIABLE.test(name) || new RegExp(`\\b${name}\\b`).test(sources)
const names = (file: string, pattern: RegExp) =>
  [...readFileSync(join(root, file), 'utf-8').matchAll(pattern)].map(([, name = '']) => name)

describe('variáveis documentadas', () => {
  it('.env.example só tem as que alguém lê', () => {
    const example = names('.env.example', /^#? ?([A-Z][A-Z0-9_]+)=/gm)
    expect(example.length).toBeGreaterThan(10)
    expect(example.filter((name) => !isRead(name))).toEqual([])
  })

  it('o guia das variáveis também', () => {
    const guide = names('LLMD/config/environment-vars.md', /^\| `([A-Z][A-Z0-9_]+)`/gm)
    expect(guide.length).toBeGreaterThan(80)
    expect(guide.filter((name) => !isRead(name))).toEqual([])
  })
})
