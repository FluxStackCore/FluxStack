import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanOutDir } from '@core/build/clean'

let base: string
let project: string

function file(...path: string[]): string {
  const full = join(base, ...path)
  mkdirSync(join(full, '..'), { recursive: true })
  writeFileSync(full, 'x')
  return full
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'fluxstack-clean-'))
  project = join(base, 'project')
  mkdirSync(project)
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('cleanOutDir', () => {
  it('apaga a saída do build e nada mais', () => {
    const old = file('project', 'dist', 'client', 'antigo.js')
    const source = file('project', 'index.ts')
    expect(cleanOutDir('dist', project)).toBeNull()
    expect(existsSync(old)).toBe(false)
    expect(existsSync(source)).toBe(true)
  })

  it('saída que ainda não existe não é erro', () => {
    expect(cleanOutDir('dist', project)).toBeNull()
  })

  // Onde maiúsculas não diferenciam pastas, `App` é a própria `app`; no Linux ela nem existe.
  const otherCase = process.platform === 'linux' ? [] : ['App/client']

  it.each(['.', '', './', 'dist/..', '..', '../vizinho', 'app', ...otherCase, 'core', 'node_modules', '.git'])(
    'recusa %j',
    (outDir) => {
      const kept = [
        file('project', 'package.json'),
        file('vizinho', 'a.txt'),
        ...['app/client', 'core', 'node_modules', '.git'].map((dir) => file('project', dir, 'a.txt')),
      ]
      mkdirSync(join(project, 'dist'))
      expect(cleanOutDir(outDir, project)).toEqual(expect.any(String))
      for (const path of kept) expect(existsSync(path), path).toBe(true)
    },
  )

  it('recusa caminho absoluto fora do projeto', () => {
    const kept = file('vizinho', 'a.txt')
    expect(cleanOutDir(join(base, 'vizinho'), project)).toEqual(expect.any(String))
    expect(existsSync(kept)).toBe(true)
  })

  it.each(['link', 'link/sub'])('recusa %s, que um link leva para fora', (outDir) => {
    const kept = file('vizinho', 'sub', 'a.txt')
    symlinkSync(join(base, 'vizinho'), join(project, 'link'), 'junction')
    expect(cleanOutDir(outDir, project)).toEqual(expect.any(String))
    expect(existsSync(kept)).toBe(true)
  })
})
