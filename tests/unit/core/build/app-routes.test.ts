import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { missingPagesNotice, routePaths, routesWithoutPage } from '@core/build/app-routes'

const model = readFileSync('app/client/src/App.tsx', 'utf-8')
const modelPages = readdirSync('app/client/src/pages', { recursive: true, encoding: 'utf-8' })

describe('rotas de App.tsx sem página', () => {
  it('o projeto do modelo não tem nenhuma', () => {
    expect(routePaths(model)).toContain('/shared-counter')
    expect(routesWithoutPage(model, modelPages)).toEqual([])
  })

  it('uma rota a mais, com e sem parâmetro, e o arquivo a criar', () => {
    const app = model.replace(
      '<Route path="*"',
      '<Route path="/clientes" element={<Clientes total={1 > 0 ? 1 : 0} />} />\n<Route path="/clientes/:id" element={<Cliente />} />\n<Route path="*"',
    )
    expect(routesWithoutPage(app, modelPages)).toEqual([
      { path: '/clientes', file: 'app/client/src/pages/clientes.tsx' },
      { path: '/clientes/:id', file: 'app/client/src/pages/clientes/[id].tsx' },
    ])
    expect(routesWithoutPage(app, [...modelPages, '(loja)/clientes/index.tsx', 'clientes\\[codigo].tsx'])).toEqual([])
  })

  it('aninhadas, com index, e o que não é rota de tela', () => {
    const app = `
      // <Route path="/comentada" element={<X />} />
      {/* <Route path="/tambem" element={<X />} /> */}
      <Routes>
        <Route path="loja" element={<Loja />}>
          <Route index element={<Vitrine />} />
          <Route path={'produto/:id'} Component={Produto} />
          <Route path="ajuda"><Route path="frete" element={<Frete />} /></Route>
          <Route path="docs/*" element={<Docs />} />
        </Route>
        <Route path="Sobre" lazy={() => import('./Sobre')} />
        {itens.map((item) => <Route key={item} path={item} element={<Item />} />)}
        <Route path="*" element={<Nada />} />
      </Routes>`
    expect(routePaths(app)).toEqual(['/loja', '/loja/produto/:id', '/loja/ajuda/frete', '/Sobre'])
    expect(routesWithoutPage(app, ['[...resto].tsx'])).toEqual([])
    expect(routesWithoutPage(app, ['loja.tsx', 'loja/produto/[id].tsx', 'loja/ajuda/frete.tsx'])).toEqual([
      { path: '/Sobre', file: 'app/client/src/pages/Sobre/index.tsx' },
    ])
  })
})

describe('aviso', () => {
  let project = ''
  afterEach(() => rmSync(project, { recursive: true, force: true }))

  it('lista as rotas e mostra o molde; sem App.tsx, nada', () => {
    project = mkdtempSync(join(tmpdir(), 'fluxstack-rotas-'))
    const client = join(project, 'app', 'client', 'src')
    mkdirSync(join(client, 'pages'), { recursive: true })
    expect(missingPagesNotice(project)).toBeNull()
    writeFileSync(join(client, 'App.tsx'), '<Route path="/clientes" element={<Clientes />} />')
    const notice = missingPagesNotice(project)
    expect(notice).toContain('App.tsx tem 1 rota sem página')
    expect(notice).toContain('/clientes   crie app/client/src/pages/clientes.tsx')
    expect(notice).toContain("'use client'")
    writeFileSync(join(client, 'pages', 'clientes.tsx'), '')
    expect(missingPagesNotice(project)).toBeNull()
  })
})
