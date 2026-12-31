import { afterEach, expect, it, vi } from 'vitest'
import { after, afterTasks } from '@core/server/after'
import { onError } from '@core/server/monitoring/errors'
import { closeScope, currentScope, newScope, runInScope, untilSent } from '@core/utils/request-scope'

afterEach(() => afterTasks())

it('espera a resposta sair, na ordem, e vê o mesmo pedido', async () => {
  const seen: unknown[] = []
  const scope = newScope('abc')
  runInScope(scope, () => {
    after(() => void seen.push(1))
    after(async () => void seen.push(currentScope()?.id))
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(seen).toEqual([])
  closeScope(scope)
  await afterTasks()
  expect(seen).toEqual([1, 'abc'])
})

it('fora de um pedido, ou com a resposta já enviada, roda em seguida', async () => {
  const run = vi.fn()
  after(run)
  expect(run).not.toHaveBeenCalled()
  const scope = newScope()
  closeScope(scope)
  runInScope(scope, () => after(() => after(run)))
  await afterTasks()
  expect(run).toHaveBeenCalledTimes(2)
})

it('erro vai para o onError e não atrapalha as outras', async () => {
  const errors: unknown[] = []
  const off = onError((error, info) => void errors.push([error, info.source, info.requestId]))
  const next = vi.fn()
  const scope = newScope('id-1')
  runInScope(scope, () => {
    after(() => {
      throw 'quebrou'
    })
    after(next)
  })
  closeScope(scope)
  await afterTasks()
  off()
  expect(errors).toEqual([['quebrou', 'after', 'id-1']])
  expect(next).toHaveBeenCalled()
})

it('página enviada aos poucos: espera o fim do envio, ou a desistência de quem pediu', async () => {
  for (const how of ['fim', 'desistência'] as const) {
    const run = vi.fn()
    const scope = newScope()
    const body = runInScope(scope, () => {
      after(run)
      return untilSent(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(1))
            if (how === 'fim') controller.close()
          },
        }),
      )
    })
    closeScope(scope)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(run).not.toHaveBeenCalled()
    const reader = body.getReader()
    await reader.read()
    if (how === 'fim') await reader.read()
    else await reader.cancel()
    await afterTasks()
    expect(run).toHaveBeenCalledOnce()
  }
})
