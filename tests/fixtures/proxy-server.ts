// Servidor com um `proxy` (core/server/proxy.ts) e as páginas de tests/fixtures/regras.
import { Elysia } from 'elysia'
import { mkdirSync, writeFileSync } from 'fs'
import { csrfProtectionPlugin } from '@fluxstack/plugin-csrf-protection'
import { rscPlugin } from '@core/plugins/built-in/rsc'
import { vitePlugin } from '@core/plugins/built-in/vite'
import { FluxStackFramework, staticFilesPlugin } from '@core/server'
import { defineProxy } from '@core/server/proxy'
import { appInstance } from '@server/app'
import { initAuth } from '@server/auth'
import { currentUser, pageRequest } from '@server/page'

for (const folder of ['fotos', 'privado']) {
  mkdirSync(`uploads/${folder}`, { recursive: true })
  writeFileSync(`uploads/${folder}/a.txt`, `arquivo de ${folder}`)
}

initAuth()

const proxy = defineProxy(async ({ path, lang, method, searchParams, redirect, next }) => {
  if (path === '/antigo') return redirect('/aberta?de=antigo', 308)
  if (path === '/fora') return redirect('https://outro.com/x')
  if (path === '/manutencao') return new Response('Voltamos já', { status: 503 })
  if (path === '/quebra') throw new Error('regra quebrada')
  if (path === '/esqueceu') return undefined as never
  const closed = ['/painel', '/api/fechada', '/api/uploads/privado'].some(
    (area) => path === area || path.startsWith(`${area}/`),
  )
  if (closed && !(await currentUser())) return redirect('/entrar')
  if (path === '/entrar' && searchParams.has('ip')) return new Response(pageRequest().ip)
  return next({
    headers: {
      'X-Frame-Options': 'DENY',
      'CDN-Cache-Control': 'public, max-age=600',
      'X-Regra': encodeURIComponent(`${method} ${path} ${lang ?? '-'}`),
      ...(path === '/aberta' && { 'Cache-Control': 'public, s-maxage=5' }),
      ...(path === '/api/reservada' && { 'Cache-Control': 'public, s-maxage=5', 'Set-Cookie': 'visto=1; Path=/' }),
    },
  })
})

const routes = new Elysia()
  .get('/api/fechada', () => ({ ok: true }))
  .get('/api/area/:nome', ({ params }) => params)
  .get('/api/reservada', ({ set }) => {
    set.headers['cache-control'] = 'private, no-store'
    return { ok: true }
  })
  .get('/feed.xml', () => 'feed')

const framework = new FluxStackFramework()
  .use(vitePlugin)
  .use(rscPlugin)
  .use(csrfProtectionPlugin)
  .use(staticFilesPlugin)
  .use(proxy) // por último: a prioridade é que o põe na frente
framework.routes(appInstance)
framework.routes(routes)
await framework.listen()
