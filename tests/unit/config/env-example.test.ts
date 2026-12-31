import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
/** Lidas pelo plugin csrf-protection, do npm. */
const PLUGIN_VARIABLE = /^CSRF_/
/** Sem a pasta vizinha `fluxstack-live` (no CI, ou num clone só deste repositório), vale o pacote instalado. */
function installedLive(): string[] {
  const dist = join(root, 'node_modules/@fluxstack/live/dist')
  try {
    return readdirSync(dist)
      .filter((file) => /\.js$/.test(file))
      .map((file) => readFileSync(join(dist, file), 'utf-8'))
  } catch {
    return []
  }
}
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
  .concat(installedLive())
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
