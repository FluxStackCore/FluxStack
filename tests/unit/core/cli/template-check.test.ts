// O pacote `fluxstack` e os arquivos do projeto andam juntos (FluxStackCore/FluxStack#116): um `bun add fluxstack@latest`
// traria um pacote que os arquivos do projeto não conhecem, e o erro apareceria longe da causa.
import { spawnSync } from 'child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, describe, expect, it } from 'vitest'
import { templateProblem } from '@core/cli/template-check'

const tmpRoot = mkdtempSync(join(tmpdir(), 'fluxstack-modelo-'))
afterAll(() => rmSync(tmpRoot, { recursive: true, force: true }))

let count = 0
function project(pkg: object): string {
  const dir = join(tmpRoot, String(++count))
  mkdirSync(dir)
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg))
  return dir
}
const withTemplate = (template?: string) =>
  project({ dependencies: { fluxstack: '~1.27.0' }, fluxstack: { ...(template && { template }), typedLinks: true } })

describe('templateProblem', () => {
  it.each(['1.27.0', '1.27.3'])('o pacote 1.27.3 serve ao modelo da %s', (template) => {
    expect(templateProblem(withTemplate(template), '1.27.3')).toBeUndefined()
  })

  it.each([
    ['1.28.0', '1.27.2'],
    ['2.0.0', '1.99.0'],
    ['1.100.0', '1.99.0'],
  ])('pacote %s com os arquivos da %s: diz o comando de upgrade', (version, template) => {
    const problem = templateProblem(withTemplate(template), version)
    expect(problem).toContain(
      `O pacote fluxstack instalado é o ${version}, e os arquivos deste projeto são da ${template}`,
    )
    expect(problem).toContain(`bunx create-fluxstack@${version} upgrade`)
    expect(problem).toContain(`bun add fluxstack@~${template.split('.').slice(0, 2).join('.')}.0`)
  })

  it('pacote mais velho que os arquivos: manda instalar o da versão do projeto, e não atualizar', () => {
    const problem = templateProblem(withTemplate('1.28.1'), '1.27.3')
    expect(problem).toContain('bun add fluxstack@~1.28.0')
    expect(problem).not.toContain('upgrade')
  })

  it('sem a versão do modelo no package.json, diz a linha a pôr', () => {
    expect(templateProblem(withTemplate(), '1.27.3')).toContain('"fluxstack": { "template": "1.27.0" }')
  })

  it('o repositório do framework e um projeto com core/ copiado não têm o que conferir', () => {
    expect(templateProblem(process.cwd())).toBeUndefined()
    expect(templateProblem(project({ dependencies: { react: '19.3.1' } }), '1.27.3')).toBeUndefined()
  })
})

it.each(['dev', 'build'])('bun run %s para antes de tudo, sai com 1 e diz o comando', (command) => {
  const cwd = withTemplate('0.1.0')
  const cli = join(process.cwd(), 'core/cli/index.ts')
  const { status, stderr } = spawnSync('bun', [cli, command], { cwd, encoding: 'utf-8', timeout: 60_000 })
  expect(status).toBe(1)
  expect(stderr).toMatch(/bunx create-fluxstack@[\d.]+ upgrade/)
})
