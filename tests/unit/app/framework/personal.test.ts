// `personal()`: o que o render da página deixa no lugar de uma parte de cada pessoa, e o que ele recusa.
import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { partElement, personal } from '@core/client/framework/personal'
import { PersonalPart } from '@core/client/framework/PersonalPart'
import { outsideAction, pageVisitor } from '@core/plugins/built-in/rsc/action-context'
import { PageCacheRegistry } from '@core/plugins/built-in/rsc/revalidate'
import { MemoryPageStore } from '@core/plugins/built-in/rsc/cache'
import { newScope, runInScope, type CacheScope } from '@core/plugins/built-in/rsc/scope'

let names = 0
const fresh = () => `parte-${++names}`
const Cart = ({ currency }: { currency?: string; items?: number[] }) => createElement('b', null, currency)

/** Como o render de uma página que vai para o cache: sem ninguém, anotando no escopo. */
function inPage<T>(render: () => T): { result: T; scope: CacheScope } {
  const scope = newScope()
  return { scope, result: outsideAction(() => runInScope(scope, render)) }
}
const element = (node: unknown) => node as ReactElement<{ id: string; fallback?: unknown }>

afterEach(() => vi.unstubAllEnvs())

describe('numa página igual para todos', () => {
  it('deixa só o lugar, com o `fallback`, e anota a parte e as props no render', () => {
    const name = fresh()
    const Part = personal(name, Cart)
    const { result, scope } = inPage(() => Part({ currency: 'BRL', items: [1, 2], fallback: 'esperando' }))
    expect(isValidElement(result)).toBe(true)
    expect(element(result).type).toBe(PersonalPart)
    expect(element(result).props.fallback).toBe('esperando')
    const [part] = [...scope.parts.values()]
    expect(part).toEqual({ id: element(result).props.id, name, props: '{"currency":"BRL","items":[1,2]}' })
    expect(part?.id).toMatch(new RegExp(`^${name}:[0-9a-f]{12}$`))
  })

  it('as mesmas props, em qualquer ordem, são a mesma parte; props diferentes, outra', () => {
    const Part = personal(fresh(), Cart)
    const id = (props: object) => element(inPage(() => Part(props)).result).props.id
    expect(id({ currency: 'BRL', items: [1] })).toBe(id({ items: [1], currency: 'BRL' }))
    expect(id({ currency: 'BRL' })).toBe(id({ currency: 'BRL', items: undefined }))
    expect(id({ currency: 'BRL' })).not.toBe(id({ currency: 'USD' }))
  })

  it.each([
    ['data', { when: new Date(0) }, 'when'],
    ['função', { onClick: () => {} }, 'onClick'],
    ['elemento', { children: createElement('i') }, 'children'],
    ['Map', { deep: { list: [new Map()] } }, 'deep.list[0]'],
    ['NaN', { n: Number.NaN }, 'n'],
  ])('recusa prop que não fica guardada com a página: %s', (_kind, props, where) => {
    const Part = personal(fresh(), Cart as (props: object) => ReactNode)
    expect(() => inPage(() => Part(props))).toThrow(`a prop \`${where}\` não é um dado simples`)
  })

  it('dentro de cached() ou cachedComponent() lança, em vez de ficar com o `fallback` para sempre', async () => {
    const Part = personal(fresh(), Cart)
    const registry = new PageCacheRegistry()
    registry.configure({ store: () => new MemoryPageStore() })
    const piece = () => registry.data({ id: 'trecho', tags: [], revalidate: undefined }, async () => String(Part({})))
    await expect(inPage(piece).result).rejects.toThrow('dentro de cached() ou cachedComponent()')
  })
})

describe('para quem pediu', () => {
  it('página com `cache = false`: a parte é montada no lugar, sem nada para depois', () => {
    const Part = personal(fresh(), Cart)
    const scope = newScope()
    const visitor = pageVisitor(new Request('http://x/conta', { headers: { cookie: 'a=1' } }))
    const result = runInScope(scope, () => visitor(() => Part({ currency: 'BRL', fallback: 'esperando' })))
    expect(element(result).type).toBe(Cart)
    expect(element(result).props).toEqual({ currency: 'BRL' })
    expect(scope.parts.size).toBe(0)
  })

  it('o servidor monta a parte anotada com uma cópia das props: uma pessoa não as altera para a seguinte', () => {
    const name = fresh()
    const Part = personal(name, Cart)
    const [part] = [...inPage(() => Part({ items: [1] })).scope.parts.values()]
    const first = element(partElement(part!)) as unknown as ReactElement<{ items: number[] }>
    first.props.items.push(99)
    const second = element(partElement(part!)) as unknown as ReactElement<{ items: number[] }>
    expect(second.type).toBe(Cart)
    expect(second.props.items).toEqual([1])
  })

  it('parte que o app não tem mais (cópia guardada por outro build): nada, e o lugar fica com o `fallback`', () => {
    expect(partElement({ id: 'sumiu:1', name: 'sumiu', props: '{}' })).toBeNull()
  })
})

describe('nome', () => {
  it('é único no app: o segundo `personal()` com o mesmo nome lança', () => {
    vi.stubEnv('DEV', false)
    const name = fresh()
    personal(name, Cart)
    expect(() => personal(name, Cart)).toThrow(`personal('${name}'): já existe uma parte com este nome`)
    expect(() => personal('', Cart)).toThrow('informe o nome')
  })

  it('em dev, salvar o arquivo registra a parte de novo sem erro', () => {
    const name = fresh()
    personal(name, Cart)
    expect(() => personal(name, Cart)).not.toThrow()
  })
})
