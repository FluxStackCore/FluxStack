// O que se vê de fora: id do pedido, métricas pelo padrão da rota, erros e after().
import { t } from 'elysia'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { FluxStackFramework } from '@core/framework/server'
import { after, afterTasks } from '@core/server/after'
import { metrics, observeAction, observeRequest, onError, proxyRequestId } from '@core/server/monitoring'
import { currentScope, untilSent } from '@core/utils/request-scope'
import { logger } from '@core/utils/logger'
import { serverLog } from '@core/utils/server-log'
import { monitoringConfig } from '@config'
import { LiveError } from '@fluxstack/live'

const framework = new FluxStackFramework()
const get = (path: string, init?: RequestInit) =>
  framework.getApp().handle(new Request(`http://localhost${path}`, init))
const seen: string[] = []

beforeAll(() => {
  framework
    .getApp()
    .get('/item/:id', ({ params }) => {
      after(() => void seen.push(`depois de ${params.id} ${currentScope()?.id}`))
      seen.push(`rota ${params.id}`)
      return { id: params.id }
    })
    .get('/quebra/:token', () => {
      throw new Error('banco caiu')
    })
    .get('/lenta', () => new Promise((resolve) => setTimeout(() => resolve('ok'), 40)))
    .get('/promessa/:id', () => ({ total: '3' }) as never, { response: { 200: t.Object({ total: t.Number() }) } })
    .get('/numero/:n', ({ params }) => params.n, { params: t.Object({ n: t.Numeric() }) })
    // Como o `auth()` de app/server/auth/middleware.ts
    .group('/minha', (app) => app.resolve(({ status }) => status(401, 'entre')).get('/conta/:id', () => 'x'))
    .get('/recusa', () => 'x', { beforeHandle: ({ status }) => status(403, 'não') })
})

describe('id do pedido', () => {
  it('vai em toda resposta, também em erro e recusa, e muda a cada pedido', async () => {
    const ids = new Set<string | null>()
    for (const path of ['/item/1', '/item/1', '/nada', '/quebra/x', '/recusa']) {
      const id = (await get(path)).headers.get('x-request-id')
      expect(id, path).toMatch(/^[\da-f]{12}$/)
      ids.add(id)
    }
    expect(ids.size).toBe(5)
  })

  it('o de fora só vale com TRUST_PROXY, e só se não tiver nada estranho', async () => {
    const sent = { 'x-request-id': 'do-proxy-1' }
    expect((await get('/item/1', { headers: sent })).headers.get('x-request-id')).not.toBe('do-proxy-1')
    expect(proxyRequestId(new Headers(sent), false)).toBeUndefined()
    expect(proxyRequestId(new Headers(sent), true)).toBe('do-proxy-1')
    for (const bad of ['a b', '{"x":1}', 'x'.repeat(65), 'é'])
      expect(proxyRequestId(new Headers({ 'x-request-id': bad }), true), bad).toBeUndefined()
  })

  it('o 500 e o onError trazem o mesmo id; o endereço não vai para o serviço de erros', async () => {
    const errors: unknown[] = []
    const off = onError((error, info) => void errors.push([(error as Error).message, info]))
    const response = await get('/quebra/segredo-123')
    off()
    const { requestId } = (await response.json()) as { requestId: string }
    expect(response.status).toBe(500)
    expect(requestId).toBe(response.headers.get('x-request-id'))
    expect(errors).toEqual([['banco caiu', { source: 'route', name: '/quebra/:token', requestId, digest: undefined }]])
    expect(JSON.stringify(errors)).not.toContain('segredo-123')
  })
})

it('resposta fora do schema é erro da rota: vai para o onError; pedido inválido, não', async () => {
  const errors: string[] = []
  const off = onError((error, { name }) => void errors.push(`${name} ${(error as Error).message}`))
  expect((await get('/promessa/1')).status).toBe(500)
  expect((await get('/numero/abc')).status).toBe(422)
  off()
  expect(errors).toEqual(['/promessa/:id A resposta da rota não segue o schema dela: total: precisa ser um número'])
})

it('401 do auth(), 403 e 422: uma linha de log cada, com o id, e a métrica da rota certa', async () => {
  const request = vi.spyOn(logger, 'request').mockImplementation(() => {})
  const ids: unknown[] = []
  request.mockImplementation(() => void ids.push(currentScope()?.id))
  const lines = [
    ['/minha/conta/7', 401, '/minha/conta/:id'],
    ['/recusa', 403, '/recusa'],
    ['/numero/abc', 422, '/numero/:n'],
    ['/item/1', 200, '/item/:id'],
  ] as const
  for (const [path, status, route] of lines) {
    request.mockClear()
    ids.length = 0
    const response = await get(path)
    expect(response.status).toBe(status)
    expect(request, path).toHaveBeenCalledOnce()
    expect(request.mock.calls[0]?.slice(0, 3)).toEqual(['GET', path, status])
    expect(ids).toEqual([response.headers.get('x-request-id')])
    expect(metrics.render()).toContain(`{method="GET",route="${route}",status="${status}"}`)
  }
  request.mockRestore()
})

it('after() roda depois da resposta, com o id do pedido', async () => {
  await afterTasks()
  seen.length = 0
  const id = (await get('/item/9')).headers.get('x-request-id')
  expect(seen).toEqual(['rota 9'])
  await afterTasks()
  expect(seen).toEqual(['rota 9', `depois de 9 ${id}`])
})

it('quem pediu foi embora antes do primeiro byte, ou enquanto a página era montada: after() roda assim mesmo', async () => {
  for (const when of ['montando', 'pronta'] as const) {
    const leave = new AbortController()
    const canceled = vi.fn()
    const ran = vi.fn()
    const request = new Request('http://localhost/pagina', { signal: leave.signal })
    await observeRequest(request, async () => {
      after(ran)
      if (when === 'montando') leave.abort()
      return new Response(untilSent(new ReadableStream({ cancel: canceled })))
    })
    if (when === 'pronta') {
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(ran).not.toHaveBeenCalled()
      leave.abort()
    }
    await afterTasks()
    expect(ran, when).toHaveBeenCalledOnce()
    expect(canceled, when).toHaveBeenCalledOnce() // o resto da página nem é montado
  }
})

describe('métricas', () => {
  it('uma série por padrão de rota; endereços inventados dividem uma só', async () => {
    for (let i = 0; i < 50; i++) {
      await get(`/item/pessoa-${i}`)
      await get(`/invente-${i}`)
    }
    await get('/item/1', { method: 'HEAD' })
    await get('/invente', { method: 'PROPFIND' })
    const text = metrics.render()
    expect(text).toContain('requests_total{method="GET",route="/item/:id",status="200"}')
    expect(text).toContain('requests_total{method="HEAD",route="/item/:id",status="200"} 1')
    expect(text).toContain('requests_total{method="GET",route="(other)",status="404"}')
    expect(text).toContain('requests_total{method="GET",route="/recusa",status="403"}')
    expect(text).not.toMatch(/pessoa-|invente|segredo|PROPFIND/)
  })

  it('action de Live Component: tempo e resultado; LiveError não é erro do servidor', async () => {
    const errors: unknown[] = []
    const off = onError((_, info) => void errors.push([info.source, info.name]))
    const call = { component: 'Conta', action: 'soma' }
    const ran = vi.fn()
    expect(
      await observeAction(call, async () => {
        after(ran)
        return 5
      }),
    ).toBe(5)
    await afterTasks()
    expect(ran).toHaveBeenCalled()
    await expect(observeAction(call, () => Promise.reject(new LiveError('SEM_ESTOQUE', 'x')))).rejects.toThrow('x')
    await expect(observeAction(call, () => Promise.reject(new Error('y')))).rejects.toThrow('y')
    off()
    expect(errors).toEqual([['live', 'Conta.soma']])
    const text = metrics.render()
    expect(text).toContain('fluxstack_live_actions_total{component="Conta",action="soma",result="ok"} 1')
    expect(text).toContain('fluxstack_live_actions_total{component="Conta",action="soma",result="error"} 2')
  })

  it('rota lenta vai para o log pelo padrão, uma vez por minuto', async () => {
    const warn = vi.spyOn(serverLog, 'warn').mockImplementation(() => {})
    const config = monitoringConfig as { slowRequestMs: number }
    config.slowRequestMs = 20
    await get('/lenta?cpf=123')
    await get('/lenta?cpf=123')
    config.slowRequestMs = 0
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]?.[0]).toMatch(/GET \/lenta levou \d+ ms/)
    warn.mockRestore()
  })
})
