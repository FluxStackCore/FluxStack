// Projeto aberto por uma junção do Windows: a pasta do terminal é a junção, e o Vite dá a cada arquivo o caminho
// verdadeiro. Se os dois não se igualam, nenhum arquivo parece do projeto, e o código do servidor vai para o navegador
// sem aviso (FluxStackCore/FluxStack#116). No Linux e no macOS o `process.cwd()` já vem resolvido.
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

it('o código do servidor continua recusado no navegador com o projeto aberto por um atalho', () => {
  const output = execFileSync('bun', ['tests/fixtures/boundary-load.ts', resolve('app/server/app.ts')], {
    cwd: link,
    encoding: 'utf-8',
  })
  expect(output).toContain('RECUSOU Código do servidor no navegador')
}, 60_000)
