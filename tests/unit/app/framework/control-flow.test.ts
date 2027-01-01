import { describe, expect, it } from 'vitest'
import { isControlFlow, isNotFound, notFound, parseRedirect, redirect } from '@core/client/framework/control-flow'

const thrown = (fn: () => never): unknown => {
  try {
    return fn()
  } catch (error) {
    return error
  }
}

describe('notFound e redirect', () => {
  it('sobrevivem à viagem até o navegador só com o digest', () => {
    const lose = (error: unknown) => ({ digest: (error as { digest: string }).digest })
    expect(isNotFound(lose(thrown(notFound)))).toBe(true)
    expect(parseRedirect(lose(thrown(() => redirect('/a;b?c=1#d', 308))))).toEqual({ url: '/a;b?c=1#d', status: 308 })
  })

  it('erro comum não é fluxo de controle', () => {
    expect(isControlFlow(new Error('x'))).toBe(false)
    expect(isControlFlow(null)).toBe(false)
  })

  it('redirect não aceita javascript:', () => {
    expect(() => redirect('javascript:alert(1)')).toThrow(/http/)
  })
})
