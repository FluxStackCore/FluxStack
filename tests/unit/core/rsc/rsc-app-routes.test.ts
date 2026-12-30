// Rotas do Elysia que o rscPlugin não pode tomar para si.
import { Elysia } from 'elysia'
import { expect, it } from 'vitest'
import { hasRoute, ownsPath } from '@core/plugins/built-in/rsc/app-routes'

it('rota do app com cara de arquivo vence a página dinâmica; endereço comum continua sendo da página', () => {
  const app = new Elysia()
    .get('/blog/feed.xml', () => '<rss/>')
    .get('/blog/novidades', () => 'x')
    .get('/api-v2', () => 'x')
  const owns = (path: string) => ownsPath(app as unknown as Elysia, path)
  expect([owns('/blog/feed.xml'), owns('/api-v2')]).toEqual([true, true])
  expect([owns('/blog/novidades'), owns('/blog/next.js')]).toEqual([false, false])
})

it('encontra endereço fixo e com parâmetro, pelo método', () => {
  const app = new Elysia().use(
    new Elysia({ prefix: '/api-v2' })
      .get('/oi', () => 'oi')
      .post('/contato', () => 'ok')
      .get('/u/:id', () => 'u'),
  )
  const found = (method: string, path: string) => hasRoute(app as unknown as Elysia, method, path)
  expect([found('GET', '/api-v2/oi'), found('POST', '/api-v2/contato'), found('GET', '/api-v2/u/7')]).toEqual([
    true,
    true,
    true,
  ])
  expect([found('POST', '/api-v2/oi'), found('GET', '/apicultura')]).toEqual([false, false])
})
