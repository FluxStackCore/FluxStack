// A fronteira compara cada arquivo com a pasta do projeto. Se a pasta estiver errada, nenhum arquivo parece do projeto,
// e o código do servidor vai para o navegador sem aviso (FluxStackCore/FluxStack#116). Dois casos em que ela engana:
//   - projeto aberto por uma junção do Windows: a pasta do terminal é a junção, e o Vite dá a cada arquivo o caminho
//     verdadeiro. No Linux e no macOS o `process.cwd()` já vem resolvido;
//   - o Vite chamado de outra pasta, com `--config`.
import { execFileSync } from 'child_process'
import { mkdtempSync, rmdirSync, symlinkSync, unlinkSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, expect, it } from 'vitest'

const folder = mkdtempSync(join(tmpdir(), 'fluxstack-juncao-'))
const link = join(folder, 'projeto')
symlinkSync(resolve('.'), link, 'junction')
// O atalho primeiro, e sem `recursive`: do outro lado está o repositório.
afterAll(() => {
  if (process.platform === 'win32') rmdirSync(link)
  else unlinkSync(link)
  rmdirSync(folder)
})

const loadServerFile = (cwd: string, config: string) =>
  execFileSync('bun', [resolve('tests/fixtures/boundary-load.ts'), config, resolve('app/server/app.ts')], {
    cwd,
    encoding: 'utf-8',
  })

const REFUSED = 'RECUSOU Código do servidor no navegador'
const OLD_CONFIG = 'tests/fixtures/vite-sem-pasta.config.ts'

it.each([
  ['a pasta do projeto', () => '.', 'vite.config.ts'],
  ['um atalho para o projeto', () => link, 'vite.config.ts'],
  ['app/client', () => 'app/client', '../../vite.config.ts'],
  ['uma pasta de fora', () => folder, resolve('vite.config.ts')],
  ['a pasta do projeto, com a configuração antiga', () => '.', OLD_CONFIG],
  ['um atalho, com a configuração antiga', () => link, OLD_CONFIG],
])(
  'o código do servidor é recusado no navegador com o Vite chamado de: %s',
  (_from, cwd, config) => {
    expect(loadServerFile(cwd(), config)).toContain(REFUSED)
  },
  60_000,
)

it.each([
  ['app/client', () => 'app/client'],
  ['uma pasta de fora', () => folder],
])(
  'com a configuração antiga, o Vite chamado de %s para e diz o que fazer',
  (_from, cwd) => {
    const output = loadServerFile(cwd(), resolve(OLD_CONFIG))
    expect(output).toContain('fluxstackVitePlugins(import.meta.dirname)')
    expect(output).not.toContain('PASSOU')
  },
  60_000,
)
