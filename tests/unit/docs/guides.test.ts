// Os guias são lidos por quem tem um projeto criado, e não este repositório: um arquivo citado precisa existir lá
// (FluxStackCore/FluxStack#132). Arquivo que o guia manda criar (`app/server/recados.ts`) não existe em lugar nenhum e passa.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createProject } from '@core/templates/create-project'

const ROOT = join(import.meta.dirname, '../../..')
const GUIDES = [
  'README.md',
  ...readdirSync(join(ROOT, 'LLMD'), { recursive: true, encoding: 'utf-8' })
    .filter((file) => file.endsWith('.md'))
    .map((file) => `LLMD/${file.replaceAll('\\', '/')}`),
].sort()

/** Como o guia diz que o arquivo é deste repositório: na mesma linha, ou no título da seção ou de uma acima dela. */
const FROM_REPOSITORY = /reposit[óo]rio do (framework|FluxStack)|framework(?:'s)? repository/i
/** Escrito pelo build: não está no Git nem no projeto recém-criado. */
const GENERATED = /^app\/client\/dist(\/.*)?$/
const PATH = /(?<![\w/.@-])((?:app|config|@?core|plugins|tests|rest-tests|scripts|public)\/[\w.\-/[\]()@]+)/g

interface Citation {
  where: string
  path: string
  excused: boolean
  /** Dentro de um bloco de código: no tutorial, é um arquivo que o leitor está criando. */
  inCode: boolean
}

function citations(guide: string): Citation[] {
  const found: Citation[] = []
  const headings: string[] = []
  let inCode = false
  readFileSync(join(ROOT, guide), 'utf-8')
    .split('\n')
    .forEach((line, index) => {
      if (/^\s*```/.test(line)) inCode = !inCode
      else if (!inCode && /^#{1,6} /.test(line)) {
        const level = line.indexOf(' ')
        headings.length = level - 1 // os títulos das seções que acabaram saem
        headings[level - 1] = line
      }
      for (const [, raw = ''] of line.matchAll(PATH)) {
        const path = raw.replace(/[.,;:)\]]+$/, '')
        // Links entre guias (`core/plugin-system.md`) e caminhos com pedaços a trocar não são arquivos do projeto.
        if (path.endsWith('.md') || /[*<{]|\.\.\./.test(path)) continue
        found.push({
          where: `${guide}:${index + 1}`,
          path,
          excused: FROM_REPOSITORY.test(line + headings.join('')),
          inCode,
        })
      }
    })
  return found
}

const within = (dir: string, path: string) =>
  [path, `${path}.ts`, `${path}.tsx`].some((candidate) => existsSync(join(dir, candidate)))
/** O framework, que no projeto é o pacote `fluxstack` e aqui é `core/`: o guia o cita como `@core/...`. */
const FRAMEWORK = /^@core\//
/** O gerador e o `upgrade` não vão no pacote. */
const inFramework = (path: string) =>
  !path.startsWith('@core/templates/') && within(join(ROOT, 'core'), path.replace(FRAMEWORK, ''))

const tmpRoot = mkdtempSync(join(tmpdir(), 'fluxstack-guias-'))
let full = ''
let empty = ''
beforeAll(async () => {
  const create = async (projectName: string, isEmpty: boolean) =>
    (await createProject({ projectName, cwd: tmpRoot, db: 'sqlite', empty: isEmpty, install: false, git: false }))
      .projectPath
  full = await create('completo', false)
  empty = await create('vazio', true)
}, 120_000)
afterAll(() => rmSync(tmpRoot, { recursive: true, force: true }))

describe('arquivos citados nos guias', () => {
  it.each(GUIDES)('%s só cita o que o projeto criado tem', (guide) => {
    const missing = citations(guide)
      .filter(({ path, excused }) => within(ROOT, path) && !GENERATED.test(path) && !excused && !within(full, path))
      .map(({ where, path }) => `${where}: ${path} existe neste repositório, mas não no projeto criado`)
    expect(missing).toEqual([])
  })

  it.each(GUIDES)('%s não cita arquivo do framework que não existe', (guide) => {
    const gone = citations(guide)
      .filter(({ path }) => (FRAMEWORK.test(path) ? !inFramework(path) : /^core\//.test(path) && !within(ROOT, path)))
      .map(({ where, path }) => `${where}: ${path}`)
    expect(gone).toEqual([])
  })

  it('os links do projeto criado apontam para guias que existem', () => {
    const linked = ['CLAUDE.md', 'README.md', 'Dockerfile', 'plugins/README.md', 'app/server/index.ts']
      .flatMap(
        (file) => readFileSync(join(full, file), 'utf-8').match(/(?<=\/blob\/main\/)(LLMD|specs)\/[\w./-]+/g) ?? [],
      )
      .map((path) => path.replace(/[.,;:)]+$/, ''))
    expect(linked).toContain('LLMD/guides/tutorial.md')
    expect(linked.filter((path) => !existsSync(join(ROOT, path)))).toEqual([])
  })

  it('o tutorial só cita o que o projeto --empty tem', () => {
    const missing = citations('LLMD/guides/tutorial.md')
      .filter(({ path, inCode }) => !inCode && within(full, path) && !within(empty, path))
      .map(({ where, path }) => `${where}: ${path}`)
    expect(missing).toEqual([])
  })
})
