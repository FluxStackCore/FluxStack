// `auth()` barra ANTES de qualquer código da rota: nem o handler nem os hooks rodam sem login.
import { afterEach, describe, expect, it } from 'vitest'
import { Elysia, t } from 'elysia'
import { auth, setAuthManagerForMiddleware } from '@server/auth/middleware'

type Manager = Parameters<typeof setAuthManagerForMiddleware>[0]

function appFor(user: { id: number } | null) {
  setAuthManagerForMiddleware({ freshGuard: () => ({ user: async () => user }) } as unknown as Manager)
  const ran: string[] = []
  const app = new Elysia()
    .get('/aberta', () => 'ok')
    .use(auth())
    .onBeforeHandle(() => {
      ran.push('hook')
    })
    .post(
      '/apagar',
      ({ user: current }) => {
        ran.push('handler')
        return { id: current.getAuthId?.() ?? 'ok' }
      },
      {
        body: t.Object({ id: t.Number() }),
      },
    )
  const post = (body: unknown) =>
    app.handle(
      new Request('http://x/apagar', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )
  return { app, post, ran }
}

describe('auth(): ordem', () => {
  afterEach(() => setAuthManagerForMiddleware(null as unknown as Manager))

  it('sem login: 401 e nada da rota executa', async () => {
    const { post, ran } = appFor(null)
    const res = await post({ id: 1 })
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ success: false, error: 'Unauthenticated' })
    expect(ran).toEqual([])
  })

  it('com login: executa; e não afeta rota declarada antes', async () => {
    const { app, post, ran } = appFor({ id: 1 })
    expect((await post({ id: 1 })).status).toBe(200)
    expect(ran).toEqual(['hook', 'handler'])
    const open = appFor(null).app
    expect((await open.handle(new Request('http://x/aberta'))).status).toBe(200)
    void app
  })
})
