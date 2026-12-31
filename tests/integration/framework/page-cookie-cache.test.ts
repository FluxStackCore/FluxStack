// Uma página `public` nunca sai com `Set-Cookie`, venha o cookie de onde vier.
import { describe, expect, it } from 'vitest'
import { FluxStackFramework } from '@core/framework/server'
import type { Plugin } from '@core/plugins'
import type { RequestContext } from '@core/plugins/types'

const PUBLIC = 'public, s-maxage=60, stale-while-revalidate=60'

/** Um servidor de páginas que se comporta mal: manda `public` junto com o cookie de alguém. */
const pages = (cookie: boolean): Plugin => ({
  name: 'paginas',
  onBeforeRoute: (ctx: RequestContext) => {
    if (ctx.path !== '/loja') return
    ctx.handled = true
    ctx.response = new Response('<p>loja</p>', {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': PUBLIC,
        ...(cookie ? { 'Set-Cookie': 'sessao=de-alguem; Path=/' } : {}),
      },
    })
  },
})

async function visit(cookie: boolean, method = 'GET') {
  const framework = new FluxStackFramework({
    server: {
      port: 0,
      host: 'localhost',
      apiPrefix: '/api',
      cors: { origins: ['*'], methods: ['GET'], headers: [], credentials: false, maxAge: 0 },
      middleware: [],
      enableRequestLogging: false,
    },
  })
  framework.use(pages(cookie))
  await framework.start()
  return framework.getApp().handle(new Request('http://localhost/loja', { method }))
}

describe('página com Set-Cookie', () => {
  it('sai `private, no-store`, com o cookie', async () => {
    for (const method of ['GET', 'HEAD']) {
      const response = await visit(true, method)
      expect(response.headers.get('set-cookie')).toContain('sessao=de-alguem')
      expect(response.headers.get('cache-control')).toBe('private, no-store')
    }
  })

  it('sem cookie, continua `public`', async () => {
    expect((await visit(false)).headers.get('cache-control')).toBe(PUBLIC)
  })
})
