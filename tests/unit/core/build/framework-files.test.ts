// As telas do framework moram em core/client/framework, que num projeto fica em node_modules (FluxStackCore/FluxStack#116).
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { frameworkFile, rscOptions } from '@core/build/framework-files'

const ROOT = join(import.meta.dirname, '../../../..')
const CORE = join(ROOT, 'core/client/framework')
const PROJECT = join(ROOT, 'app/client/src/framework')
/** Os dois que têm a cara do site. */
const OWN = ['LivePage.tsx', 'LiveShell.tsx']

describe('app/client/src/framework', () => {
  it.each(readdirSync(PROJECT).filter((name) => !OWN.includes(name)))('%s só aponta para o framework', (name) => {
    const code = readFileSync(join(PROJECT, name), 'utf8').replace(/^\/\/.*\s+/gm, '')
    expect(code.trim()).toBe(`export * from '@core/client/framework/${name.replace(/\.tsx?$/, '')}'`)
    expect(existsSync(join(CORE, name))).toBe(true)
    // `export *` deixa o default para trás.
    expect(readFileSync(join(CORE, name), 'utf8')).not.toMatch(/^export default /m)
  })
})

describe('o que uma tela do framework pode escrever', () => {
  const screens = readdirSync(CORE).filter((name) => /\.tsx?$/.test(name))
  const read = (name: string) => readFileSync(join(CORE, name), 'utf8')

  it('classe, só a de default-screen.css ou a que recebeu: o Tailwind do projeto não lê as de node_modules', () => {
    const own = [...read('default-screen.css').matchAll(/\.(fluxstack-[\w-]+)/g)].map(([, name]) => `"${name}"`)
    const used = screens.flatMap((name) =>
      [...read(name).matchAll(/\bclassName\s*=\s*("[^"]*"|\S*)/g)].map(([, value]) => value),
    )
    expect(used).toContain('"fluxstack-screen"')
    expect(used.filter((value) => value !== '{className}' && !own.includes(value ?? ''))).toEqual([])
  })

  it('`style`, só o da imagem: uma CSP sem unsafe-inline em style-src bloqueia o que vai no HTML', () => {
    expect(screens.filter((name) => /\bstyle=/.test(read(name)))).toEqual(['Image.tsx'])
  })
})

it('as entradas do RSC são arquivos do framework', () => {
  const entries = Object.values(rscOptions().entries ?? {})
  expect(entries).toHaveLength(3)
  expect(entries.filter((file) => !file.includes('/core/client/framework/') || !existsSync(file))).toEqual([])
})

it('as telas do framework vão num arquivo só para o navegador, menos as do Live', () => {
  const chunk = (id: string) => rscOptions().clientChunks?.({ id, normalizedId: 'o-proprio', serverChunk: 'x' })
  expect(chunk(frameworkFile('@core/client/framework/address.tsx') ?? '')).toBe('framework')
  expect(chunk(frameworkFile('@core/client/framework/LiveConnection.tsx') ?? '')).toBe('o-proprio')
  expect(chunk(join(PROJECT, 'LiveShell.tsx'))).toBe('o-proprio')
})

it('reconhece um import do framework pelos três nomes, e mais nenhum', () => {
  const file = frameworkFile('@core/utils/href')
  expect(file).toMatch(/\/core\/utils\/href$/)
  expect(['@/core/utils/href', 'fluxstack/utils/href'].map(frameworkFile)).toEqual([file, file])
  expect(['./core/x', '@corea/x', '@/app/core/x', 'fluxstack-outro/x', 'react'].filter(frameworkFile)).toEqual([])
})
