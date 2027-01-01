import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix } from 'node:path'
import ts from 'typescript'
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
    expect(needed.length).toBeGreaterThan(150)
    expect(needed.filter((file) => !files.has(file))).toEqual([])
  })

  it('não leva segredos nem arquivos gerados', () => {
    const unwanted = [...files].filter(
      (file) => /(^|\/)\.env($|\.(?!example))/.test(file) || /^(dist|tests|uploads|logs)\/|\.live-stubs\//.test(file),
    )
    expect(unwanted).toEqual([])
  })

  // O framework sai no pacote `fluxstack` (#116). Do core, aqui só vai o que o gerador e o `upgrade` importam.
  it('não leva o framework, e leva tudo o que o comando importa', () => {
    const inCore = [...files].filter((file) => file.startsWith('core/'))
    expect(inCore).toContain('core/package.json') // de onde o gerador sabe o que chega com o framework
    expect(inCore.filter((file) => !/^core\/(package\.json$|templates\/|utils\/)/.test(file))).toEqual([])

    const missing = new Set<string>()
    const seen = new Set<string>()
    const follow = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      for (const { fileName: path } of ts.preProcessFile(readFileSync(file, 'utf-8')).importedFiles) {
        if (!path.startsWith('.')) continue
        const target = posix.join(posix.dirname(file), `${path}.ts`)
        if (files.has(target)) follow(target)
        else missing.add(`${file}: ${path}`)
      }
    }
    follow('create-fluxstack.ts')
    expect(seen.size).toBeGreaterThan(8)
    expect([...missing]).toEqual([])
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
    for (const file of ['app/server/live/LiveCounter.ts', ...generated]) {
      mkdirSync(dirname(join(dir, file)), { recursive: true })
      writeFileSync(join(dir, file), '')
    }
    expect([...pack(dir)].sort()).toEqual(['app/server/live/LiveCounter.ts', 'package.json'])
  })
})
