import { describe, expect, it } from 'vitest'
import { mergePackageJson } from '@core/templates/merge-package-json'

const unused = () => false
const deps = (dependencies: Record<string, string>) => ({ dependencies })

describe('mergePackageJson', () => {
  it('atualiza o que o dono não mexeu e guarda o que é dele', () => {
    const { merged, notes } = mergePackageJson(
      { name: 'loja', scripts: { dev: 'a', test: 'vitest' }, ...deps({ react: '^19.2.0', chalk: '^5.0.0' }) },
      {
        name: 'loja',
        scripts: { dev: 'a', test: 'vitest', seed: 'bun seed.ts' },
        ...deps({ react: '^19.2.0', chalk: '^5.0.0', stripe: '^18.0.0' }),
      },
      { name: 'loja', scripts: { dev: 'b', test: 'bun test' }, ...deps({ react: '^19.3.1', elysia: '^1.4.0' }) },
      unused,
    )
    expect(merged).toEqual({
      name: 'loja',
      scripts: { dev: 'b', test: 'bun test', seed: 'bun seed.ts' },
      ...deps({ react: '^19.3.1', stripe: '^18.0.0', elysia: '^1.4.0' }),
    })
    expect(notes).toEqual([])
  })

  it.each([
    ['sem a linha', { empty: true }, { empty: true, template: '1.28.0' }],
    ['sem o campo inteiro', undefined, { template: '1.28.0' }],
    ['com outro número', { empty: true, template: '1.26.9' }, { empty: true, template: '1.28.0' }],
  ])('a versão do modelo é sempre a nova, também %s', (_case, mine, expected) => {
    const model = (template: string) => ({ name: 'loja', fluxstack: { empty: true, template } })
    const own = { name: 'loja', ...(mine && { fluxstack: mine }) }
    const { merged, notes } = mergePackageJson(model('1.27.0'), own, model('1.28.0'), unused)
    expect(merged).toEqual({ name: 'loja', fluxstack: expected })
    expect(notes).toEqual([])
  })

  it('com testes do dono em Vitest, o script e as dependências de teste ficam como estão', () => {
    const base = {
      scripts: { dev: 'a', test: 'vitest', 'test:ui': 'vitest --ui' },
      devDependencies: { vitest: '^5.1.2', '@vitest/ui': '^5.1.2', jsdom: '^31.3.0', rollup: '5.2.1' },
    }
    const next = { scripts: { dev: 'b', test: 'bun test' }, devDependencies: {} }
    const { merged, notes } = mergePackageJson(base, base, next, unused, { keepVitest: true })
    expect(merged).toEqual({
      scripts: { dev: 'b', test: 'vitest', 'test:ui': 'vitest --ui' },
      devDependencies: { vitest: '^5.1.2', '@vitest/ui': '^5.1.2', jsdom: '^31.3.0' },
    })
    expect(notes).toEqual([
      'os seus testes usam o Vitest: os scripts de teste e as dependências dele (vitest, @vitest/ui, jsdom) ficam como estão',
    ])
  })

  it('dois mudaram a mesma dependência: fica a mais nova, e avisa', () => {
    const base = deps({ vite: '^8.0.0', react: '^19.0.0' })
    const { merged, notes } = mergePackageJson(
      base,
      deps({ vite: '^8.1.0', react: '^19.9.0' }),
      deps({ vite: '^8.4.6', react: '^19.3.1' }),
      unused,
    )
    expect(merged).toEqual(deps({ vite: '^8.4.6', react: '^19.9.0' }))
    expect(notes).toHaveLength(2)
  })

  it('versão que não se compara e script mudado dos dois lados ficam como o dono deixou', () => {
    const { merged, notes } = mergePackageJson(
      { scripts: { dev: 'a' }, ...deps({ vite: '^8.0.0' }) },
      { scripts: { dev: 'meu' }, ...deps({ vite: 'github:eu/vite' }) },
      { scripts: { dev: 'b' }, ...deps({ vite: '^8.4.6' }) },
      unused,
    )
    expect(merged).toEqual({ scripts: { dev: 'meu' }, ...deps({ vite: 'github:eu/vite' }) })
    expect(notes.join('\n')).toMatch(/scripts\.dev.*"b"[\s\S]*dependencies\.vite/)
  })

  it('o que o dono apagou continua apagado', () => {
    const { merged, notes } = mergePackageJson(
      deps({ 'react-icons': '^5.0.0', uuid: '^1.0.0' }),
      deps({}),
      deps({ 'react-icons': '^5.7.0', uuid: '^1.0.0' }),
      unused,
    )
    expect(merged).toEqual(deps({}))
    expect(notes).toHaveLength(1)
  })

  it('dependência que saiu do modelo fica se o código do dono a importa', () => {
    const base = deps({ vitest: '^5.0.0', jsdom: '^31.0.0' })
    const { merged, notes } = mergePackageJson(base, base, deps({}), (name) => name === 'vitest')
    expect(merged).toEqual(deps({ vitest: '^5.0.0' }))
    expect(notes[0]).toContain('vitest')
  })
})
