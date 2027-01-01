import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { FILES_TO_COPY } from '@core/templates/create-project'

const run = (command: string, cwd?: string) =>
  execFileSync(command, { cwd, encoding: 'utf-8', shell: true, stdio: ['ignore', 'pipe', 'ignore'] })

describe('pacote create-fluxstack', () => {
  const pack = (cwd?: string) => {
    const packed: { files: { path: string }[] }[] = Object.values(JSON.parse(run('npm pack --dry-run --json', cwd)))
    return new Set(packed[0]?.files.map((file) => file.path))
  }
  const files = pack()

  // Ficam fora: bun.lock e bunfig.toml (o projeto resolve as próprias versões) e .gitignore (o npm nunca o publica).
  it('leva tudo o que o gerador copia', () => {
    const needed = run(`git ls-files ${FILES_TO_COPY.join(' ')}`)
      .split('\n')
      .filter((file) => file && !/^(bun\.lock|bunfig\.toml)$|(^|\/)(CLAUDE\.md|COMPONENTS\.md|\.gitignore)$/.test(file))
    expect(needed.length).toBeGreaterThan(200)
    expect(needed.filter((file) => !files.has(file))).toEqual([])
  })

  it('não leva segredos nem arquivos gerados', () => {
    const unwanted = [...files].filter(
      (file) => /(^|\/)\.env($|\.(?!example))/.test(file) || /^(dist|tests|uploads|logs)\/|\.live-stubs\//.test(file),
    )
    expect(unwanted).toEqual([])
  })

  // Numa pasta à parte, com os arquivos lá: num clone novo, como o do CI, eles não existem e nada seria conferido.
  it('não leva as listas do Live que o dev gerou na máquina de quem publica, como a 1.26.0 levou', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fluxstack-pacote-'))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    for (const file of ['package.json', '.npmignore']) copyFileSync(file, join(dir, file))
    const generated = [
      '.fluxstack/live-components.ts',
      '.fluxstack/live-rooms.ts',
      'app/server/live/auto-generated-components.ts',
      'core/server/live/auto-generated-components.ts',
      'core/server/live/auto-generated-rooms.ts',
    ]
    for (const file of ['core/server/live/registry.ts', ...generated]) {
      mkdirSync(dirname(join(dir, file)), { recursive: true })
      writeFileSync(join(dir, file), '')
    }
    expect([...pack(dir)].sort()).toEqual(['core/server/live/registry.ts', 'package.json'])
  })
})
