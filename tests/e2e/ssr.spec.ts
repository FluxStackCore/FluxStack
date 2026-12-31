import { test, expect } from '@playwright/test'

// SSR/RSC (modo padrão): o HTML chega renderizado do servidor, sem depender de JS.
test.describe('SSR (RSC)', () => {
  test('GET / devolve HTML renderizado no servidor', async ({ request }) => {
    const res = await request.get('/')
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('text/html')
    const html = await res.text()
    // Conteúdo da home já no HTML (não um <div id="root"></div> vazio de SPA).
    expect(html).toContain('TypeScript full stack.')
    expect(html).toContain('Runtime rápido')
    expect(html).toContain('Renderizado no servidor (RSC)')
  })

  for (const [path, text] of [
    ['/counter', 'Sala isolada'],
    ['/form', 'Formulário de contato'],
    ['/auth', 'Autentique a conexão Live'],
    ['/ping-pong', 'Medidor de latência'],
    ['/room-chat', 'Engenharia'],
    ['/shared-counter', 'Contador compartilhado'],
  ] as const) {
    test(`${path}: Live no HTML inicial, visível sem JS e hidratado sem diferença`, async ({
      request,
      browser,
      page,
    }) => {
      const html = await (await request.get(path)).text()
      expect(html).toContain(text)
      expect(html).not.toContain('Conectando ao Live')

      const ctx = await browser.newContext({ javaScriptEnabled: false })
      try {
        const noJs = await ctx.newPage()
        await noJs.goto(path)
        await expect(noJs.getByText(text).first()).toBeVisible()
      } finally {
        await ctx.close()
      }

      const problems: string[] = []
      page.on('console', (m) => {
        if (m.type() === 'error' && /hydrat|did not match/i.test(m.text())) problems.push(m.text())
      })
      page.on('pageerror', (e) => problems.push(e.message))
      const mounted = page.waitForRequest(
        (r) => r.method() === 'POST' && (r.postData() ?? '').includes('COMPONENT_MOUNT'),
      )
      await page.goto(path)
      await mounted
      expect(problems).toEqual([])
    })
  }

  test('texto digitado antes de o JS chegar vai para o servidor', async ({ page }) => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(/entry\.browser/, async (route) => {
      await gate
      await route.continue()
    })
    await page.goto('/form', { waitUntil: 'commit' })
    const email = page.getByPlaceholder('ada@exemplo.com')
    await email.fill('cedo@x.dev')
    release()
    await expect(page.locator('pre code')).toContainText('cedo@x.dev', { timeout: 25_000 })
    await expect(email).toHaveValue('cedo@x.dev')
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
