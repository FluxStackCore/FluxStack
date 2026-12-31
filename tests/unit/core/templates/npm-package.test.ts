import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { FILES_TO_COPY } from '@core/templates/create-project'

const run = (command: string) =>
  execFileSync(command, { encoding: 'utf-8', shell: true, stdio: ['ignore', 'pipe', 'ignore'] })

describe('pacote create-fluxstack', () => {
  const packed: { files: { path: string }[] }[] = Object.values(JSON.parse(run('npm pack --dry-run --json')))
  const files = new Set(packed[0]?.files.map((file) => file.path))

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
      (file) =>
        /(^|\/)\.env($|\.(?!example))/.test(file) ||
        /^(dist|tests|uploads|logs|\.fluxstack)\/|\.live-stubs\//.test(file) ||
        // As listas do Live que o dev gera na máquina de quem publica: a 1.26.0 saiu com elas.
        /auto-generated-(components|rooms)\.ts$/.test(file),
    )
    expect(unwanted).toEqual([])
  })
})
