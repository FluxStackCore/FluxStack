// Links conferidos pelo TypeScript: o arquivo gerado e o que o `tsc` diz com ele e sem ele.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routeTypes, watchRouteTypes, writeRouteTypes } from '@core/build/route-types'

const ROOT = resolve(__dirname, '../../../..')
let project = ''

const put = (file: string, text = 'export default () => null\n') => {
  mkdirSync(dirname(join(project, file)), { recursive: true })
  writeFileSync(join(project, file), text)
}
const page = (name: string) => put(`app/client/src/pages/${name}`)
const generated = () => readFileSync(join(project, '.fluxstack/routes.d.ts'), 'utf-8')

beforeEach(() => {
  project = mkdtempSync(join(ROOT, 'node_modules', '.tipos-'))
})
afterEach(() => rmSync(project, { recursive: true, force: true }))

const addresses = (...files: string[]) => [...routeTypes(files).matchAll(/\| `(.*)`$/gm)].map(([, path]) => path)

describe('endereços', () => {
  it('um por página: sem o grupo, sem telas especiais e sem componentes', () => {
    expect(
      addresses(
        'index.tsx',
        'sobre.tsx',
        '(loja)/carrinho.tsx',
        '(loja)/_layout.tsx',
        'blog/index.tsx',
        'blog\\[slug].tsx',
        'blog/Comentarios.tsx',
        'user/[id]/posts.tsx',
        'docs/[...resto].tsx',
      ),
    ).toEqual(['/', '/blog', '/blog/${string}', '/carrinho', '/docs/${string}', '/sobre', '/user/${string}/posts'])
  })

  it('acento vale escrito e codificado, e um nome estranho não quebra o arquivo', () => {
    expect(addresses('preços.tsx')).toEqual(['/preços', '/pre%C3%A7os'].sort())
    expect(addresses('a`${b}.tsx')).toContain('/a\\`\\${b}')
  })

  it('sem página nenhuma, continua um arquivo válido', () => {
    expect(routeTypes([])).toContain('path: never')
  })
})

describe('arquivo gerado', () => {
  it('fica fora do Git, não é regravado à toa e some ao desligar', () => {
    page('index.tsx')
    writeRouteTypes(true, project)
    expect(readFileSync(join(project, '.fluxstack/.gitignore'), 'utf-8')).toBe('*\n')
    const { mtimeMs } = statSync(join(project, '.fluxstack/routes.d.ts'))
    writeRouteTypes(true, project)
    expect(statSync(join(project, '.fluxstack/routes.d.ts')).mtimeMs).toBe(mtimeMs)
    writeRouteTypes(false, project)
    expect(existsSync(join(project, '.fluxstack/routes.d.ts'))).toBe(false)
  })

  it('página criada ou apagada com o dev ligado muda o tipo', async () => {
    page('index.tsx')
    const stop = watchRouteTypes(true, project)
    try {
      expect(generated()).not.toContain('/nova')
      page('nova.tsx')
      await vi.waitFor(() => expect(generated()).toContain('`/nova`'), 5000)
      rmSync(join(project, 'app/client/src/pages/nova.tsx'))
      await vi.waitFor(() => expect(generated()).not.toContain('/nova'), 5000)
    } finally {
      stop()
    }
  })
})

/** Cada linha com `// erro` deve ser acusada, e nenhuma outra. */
const USAGE = `
import type { Href } from '@core/utils/href'
import { defineProxy } from '@core/server/proxy'
import { createI18n } from '@client/src/framework/i18n'
import { redirect } from '@client/src/framework/control-flow'
import { navigate, prefetch } from '@client/src/framework/navigation'
import { RscLink } from '@client/src/framework/RscLink'

const { href } = createI18n({ 'pt-BR': {} }, { en: {} })
declare const slug: string
declare const saved: string

export const links = [
  <RscLink href="/">a</RscLink>,
  <RscLink href="/sobre?de=menu#fim">a</RscLink>,
  <RscLink href="/carrinho">a</RscLink>,
  <RscLink href={\`/blog/\${slug}\`}>a</RscLink>,
  <RscLink href={\`/blog/\${slug}?p=2\`}>a</RscLink>,
  <RscLink href="https://site.com">a</RscLink>,
  <RscLink href="#fim">a</RscLink>,
  <RscLink href="?pagina=2">a</RscLink>,
  <RscLink href="mailto:a@b.com">a</RscLink>,
  <RscLink href="tel:+55">a</RscLink>,
  <RscLink href="/api/uploads/a.pdf">a</RscLink>,
  <RscLink href="/tabela.pdf" download>a</RscLink>,
  <RscLink href="/swagger" external>a</RscLink>,
  <RscLink href={saved as Href}>a</RscLink>,
  <RscLink href={href('/sobre')}>a</RscLink>,
  <RscLink href={href(\`/blog/\${slug}\`, 'en')}>a</RscLink>,
  <RscLink href="/sobr">a</RscLink>, // erro
  <RscLink href="/loja/carrinho">a</RscLink>, // erro
  <RscLink href={\`/blgo/\${slug}\`}>a</RscLink>, // erro
  <RscLink href={saved}>a</RscLink>, // erro
  <RscLink href={href('/sobr')}>a</RscLink>, // erro
]
export function go() {
  navigate('/sobre', { replace: true })
  prefetch(\`/blog/\${slug}\`)
  navigate('/sobr') // erro
  prefetch('/sobr') // erro
}
export const back = () => redirect('/sobre', 308)
export const wrong = () => redirect('/sobr') // erro
export const proxy = defineProxy(({ path, redirect, next }) => {
  if (path === '/a') return redirect('/sobre')
  if (path === '/b') return redirect('/sobr') // erro
  return next()
})
`

function typeErrors(): number[] {
  put('uso.tsx', USAGE)
  put(
    'tsconfig.json',
    JSON.stringify({
      extends: '../../tsconfig.json',
      include: [
        'uso.tsx',
        '.fluxstack/*.d.ts',
        '../../app/client/src/vite-env.d.ts',
        '../../app/client/src/framework/vite-rsc.d.ts',
      ],
      exclude: [],
    }),
  )
  try {
    execFileSync(
      'node',
      [join(ROOT, 'node_modules/typescript/bin/tsc'), '--noEmit', '--pretty', 'false', '-p', project],
      {
        cwd: project,
        encoding: 'utf-8',
      },
    )
    return []
  } catch (error) {
    const { stdout } = error as { stdout: string }
    return stdout
      .split('\n')
      .filter((line) => line.includes('error TS'))
      .map((line) => Number(/^uso\.tsx\((\d+),/.exec(line)?.[1] ?? expect.fail(line)))
  }
}

describe('o que o TypeScript diz', () => {
  it('com o arquivo gerado: link para página que não existe é erro, com e sem parâmetro', () => {
    for (const name of ['index.tsx', 'sobre.tsx', 'blog/[slug].tsx', '(loja)/carrinho.tsx']) page(name)
    writeRouteTypes(true, project)
    const wrong = USAGE.split('\n').flatMap((line, i) => (line.endsWith('// erro') ? [i + 1] : []))
    expect(wrong).toHaveLength(9)
    expect(typeErrors()).toEqual(wrong)
  }, 120_000)

  it('sem ele, nada muda: qualquer texto serve, como num projeto atualizado', () => {
    expect(typeErrors()).toEqual([])
  }, 120_000)
})
