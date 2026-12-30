// Rotas do Elysia que o rscPlugin não pode tomar para si.
import { Elysia } from 'elysia'
import { expect, it } from 'vitest'
import { hasRoute } from '@core/plugins/built-in/rsc/app-routes'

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
