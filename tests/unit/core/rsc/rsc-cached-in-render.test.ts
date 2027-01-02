// `cached()` criado dentro do render de uma pessoa (parte pessoal, página com `cache = false`): o que a função
// captura de fora não entra na chave, então o resultado não pode ser guardado para os outros.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { pageRequest, pageVisitor } from '@core/plugins/built-in/rsc/action-context'
import { MemoryPageStore } from '@core/plugins/built-in/rsc/cache'
import { pageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { cached } from '@server/cache'

let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  const store = new MemoryPageStore()
  pageCacheRegistry.configure({ store: () => store })
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  pageCacheRegistry.configure(null)
  vi.restoreAllMocks()
})

/** O render de uma parte pessoal: lê quem pediu e cria ali mesmo um `cached()` que o captura. */
const render = (name: string, runs: { count: number }) =>
  pageVisitor(new Request('http://x/conta', { headers: { cookie: `nome=${name}` } }))(() => {
    const who = pageRequest().cookies.get('nome')
    const orders = cached(
      async () => {
        runs.count++
        return `pedidos de ${who}`
      },
      { key: 'no-render:pedidos' },
    )
    return orders()
  })

it('não guarda nada: cada pessoa recebe o que a função calcula para ela, e um aviso diz por quê', async () => {
  const runs = { count: 0 }
  expect(await render('Ana', runs)).toBe('pedidos de Ana')
  expect(await render('Bia', runs)).toBe('pedidos de Bia')
  expect(await render('Ana', runs)).toBe('pedidos de Ana')
  expect(runs.count).toBe(3)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(String(warn.mock.calls[0]?.[0])).toContain(
    "cached('no-render:pedidos') foi criado durante o render de uma pessoa",
  )
})

it('criado no topo do módulo continua guardando, também quando chamado do render de uma pessoa', async () => {
  const runs = { count: 0 }
  const top = cached(
    async (id: string) => {
      runs.count++
      return `produto ${id}`
    },
    { key: 'no-render:topo' },
  )
  const visit = (name: string) =>
    pageVisitor(new Request('http://x/conta', { headers: { cookie: `nome=${name}` } }))(() => top('7'))
  expect([await visit('Ana'), await visit('Bia')]).toEqual(['produto 7', 'produto 7'])
  expect(runs.count).toBe(1)
  expect(warn).not.toHaveBeenCalled()
})
