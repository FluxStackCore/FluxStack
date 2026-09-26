import { test, expect } from './fixtures'

// SSR/RSC (modo padrão): o HTML chega renderizado do servidor, sem depender de JS.
test.describe('SSR (RSC)', () => {
  test('GET / devolve HTML renderizado no servidor', async ({ request }) => {
    const res = await request.get('/')
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('text/html')
    const html = await res.text()
    // Conteúdo da home já no HTML (não um <div id="root"></div> vazio de SPA).
    expect(html).toContain('TypeScript full stack.')
    expect(html).toContain('Runtime rapido')
    expect(html).toContain('Server Rendered (RSC)')
  })

  test('página Live: cabeçalho vem do servidor, Live monta no cliente', async ({ request }) => {
    const res = await request.get('/counter')
    expect(res.status()).toBe(200)
    const html = await res.text()
    expect(html).toContain('Counters')
    // ClientOnly: no SSR o Live ainda é placeholder.
    expect(html).toContain('Conectando ao Live')
  })

  test('rota inexistente responde 404', async ({ request, page }) => {
    const res = await request.get('/rota-que-nao-existe-e2e')
    expect(res.status()).toBe(404)

    const nav = await page.goto('/rota-que-nao-existe-e2e')
    expect(nav?.status()).toBe(404)
  })

  test('funciona sem JavaScript (HTML puro do servidor)', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false })
    try {
      const page = await ctx.newPage()
      await page.goto('/')
      await expect(page.getByRole('heading', { name: /FluxStack/ })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Live Components' })).toBeVisible()
    } finally {
      await ctx.close()
    }
  })
})
