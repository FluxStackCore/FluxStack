import type { Page } from '@playwright/test'
import { test, expect } from '@playwright/test'

// App real com as páginas de tests/fixtures/pages (servidor `rsc` do playwright.config).
const go = (page: Page, href: string) => page.getByRole('link', { name: `ir ${href}`, exact: true }).click()

/** Espera a hidratação e marca a aba: a marca some se a página recarregar. */
async function open(page: Page, path = '/') {
  await page.goto(path)
  await expect(async () => {
    await page.getByTestId('raiz').click()
    await expect(page.getByTestId('raiz')).not.toHaveText('raiz: 0', { timeout: 200 })
  }).toPass()
  await page.evaluate(() => {
    document.documentElement.dataset.marca = 'sim'
  })
}
const stayed = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-marca', 'sim')

test.describe('status HTTP no primeiro acesso', () => {
  for (const [path, status, text] of [
    ['/artigos/a', 200, 'Artigo <!-- -->a'],
    ['/artigos/sumiu', 404, 'Artigo não encontrado'],
    ['/artigos/x/y', 404, 'Artigo não encontrado'],
    ['/nao-existe', 404, 'Esta página não existe'],
    ['/artigos/erro', 500, 'erro raiz'],
    ['/quebrado', 500, 'erro raiz'],
  ] as const) {
    test(`${path} → ${status}`, async ({ request }) => {
      const res = await request.get(path)
      expect(res.status()).toBe(status)
      expect(await res.text()).toContain(text)
    })
  }

  test('redirect: 307 no HTML e destino em header na navegação', async ({ request }) => {
    const html = await request.get('/artigos/mudou', { maxRedirects: 0 })
    expect(html.status()).toBe(307)
    expect(html.headers().location).toBe('/artigos/b?de=mudou')
    const rsc = await request.get('/artigos/mudou.rsc', { maxRedirects: 0 })
    expect(rsc.headers()['x-rsc-redirect']).toBe('/artigos/b?de=mudou')
  })

  test('title e description dependem dos params', async ({ request }) => {
    const html = await (await request.get('/artigos/a')).text()
    expect(html).toContain('<title>Artigo a</title>')
    expect(html).toContain('<meta name="description" content="Sobre a"/>')
    expect(html).toContain('<html lang="en">')
    expect(html).toContain('<link rel="canonical" href="/artigos/a"/>')
    expect(html).toContain('<meta property="og:title" content="Artigo a"/>')
  })

  test('sitemap.xml e robots.txt', async ({ request, baseURL }) => {
    const sitemap = await request.get('/sitemap.xml')
    expect(sitemap.headers()['content-type']).toBe('application/xml')
    const xml = await sitemap.text()
    for (const path of ['/lento', '/artigos/a']) expect(xml).toContain(`<loc>${baseURL}${path}</loc>`)
    expect(await (await request.get('/robots.txt')).text()).toContain(`Sitemap: ${baseURL}/sitemap.xml`)
  })
})

test('hidrata sem erros no console', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await open(page, '/artigos/a')
  await open(page, '/lento')
  await expect(page.getByText('parte lenta pronta')).toBeVisible()
  expect(errors).toEqual([])
})

test('layouts continuam montados; a página troca com os params', async ({ page }) => {
  await open(page)
  await go(page, '/artigos/a')
  await page.getByTestId('artigos').click()
  await page.getByTestId('pagina').click()
  await expect(page).toHaveTitle('Artigo a')
  await go(page, '/artigos/b')
  await expect(page).toHaveTitle('Artigo b')
  await expect(page.getByTestId('artigos')).toHaveText('artigos: 1')
  await expect(page.getByTestId('pagina')).toHaveText('pagina: 0')
  await stayed(page)
})

test('acento no endereço, e nome com cara de arquivo', async ({ page, request }) => {
  await page.goto('/artigos/promoção')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Artigo promoção')
  await page.goto('/artigos/next.js')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Artigo next.js')
  expect((await request.get('/artigos/x%')).status()).toBe(404)
  const disguised = await request.get('/%61rtigos/a', { maxRedirects: 0 })
  expect([disguised.status(), disguised.headers().location]).toEqual([308, '/artigos/a'])
})

test('leitor de tela: a página nova é anunciada e o menu diz qual é a atual', async ({ page }) => {
  await open(page)
  await page.getByRole('navigation').getByRole('link', { name: 'longa' }).click()
  await expect(page).toHaveURL('/longa')
  await expect(page.locator('.sr-only[aria-live=polite]')).toHaveText(await page.title())
  await expect(page.getByRole('navigation').locator('[aria-current=page]')).toHaveAttribute('href', '/longa')
})

test('404, erro e redirect na navegação, sem recarregar', async ({ page }) => {
  await open(page)
  await go(page, '/artigos/sumiu')
  await expect(page.getByRole('heading', { name: 'Artigo não encontrado' })).toBeVisible()
  await go(page, '/artigos/erro')
  await expect(page.getByTestId('erro-raiz')).toBeVisible()
  await go(page, '/artigos/mudou')
  await expect(page).toHaveURL('/artigos/b?de=mudou')
  await stayed(page)
})

test('erro no navegador fica no segmento e `reset` recupera', async ({ page }) => {
  await open(page, '/artigos/a')
  await page.getByText('quebrar').click()
  await expect(page.getByTestId('erro-raiz')).toContainText('falha no navegador')
  await page.getByText('repetir').click()
  await expect(page.getByRole('heading', { name: 'Artigo a' })).toBeVisible()
  await stayed(page)
})

test('depois do início do envio: loading, e então 404, erro ou redirect', async ({ page }) => {
  await open(page)
  await go(page, '/tardio/ok')
  await expect(page.getByTestId('carregando')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Chegou ok' })).toBeVisible()
  await go(page, '/tardio/sumiu')
  await expect(page.getByRole('heading', { name: '404' })).toBeVisible()
  await go(page, '/tardio/erro')
  await expect(page.getByTestId('erro-raiz')).toBeVisible()
  await go(page, '/tardio/mudou')
  await expect(page).toHaveURL('/artigos/b')
  await stayed(page)
  // No primeiro acesso o HTML já começou a sair com 200: o navegador conclui.
  await page.goto('/tardio/mudou')
  await expect(page).toHaveURL('/artigos/b')
})

test('hash, query, voltar/avançar e rolagem', async ({ page }) => {
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY))
  const click = (href: string) => page.locator(`a[href="${href}"]`).evaluate((a: HTMLElement) => a.click())
  await open(page, '/longa')
  await page.evaluate(() => window.scrollTo(0, 1000))
  await expect.poll(scrollY).toBeGreaterThan(900)
  const before = await scrollY()

  await click('/longa?p=2')
  await expect(page).toHaveURL('/longa?p=2')
  await expect.poll(scrollY).toBe(0)

  await page.goBack()
  await expect(page).toHaveURL('/longa')
  await expect.poll(async () => Math.abs((await scrollY()) - before)).toBeLessThan(50)

  await page.goForward()
  await expect(page).toHaveURL('/longa?p=2')
  await expect.poll(scrollY).toBe(0)

  await go(page, '/artigos/a')
  await expect(page).toHaveTitle('Artigo a')
  await click('/longa#fim')
  await expect(page).toHaveURL('/longa#fim')
  await expect.poll(scrollY).toBeGreaterThan(2000)
  await stayed(page)
})

test('fetch que falha vira carregamento normal', async ({ page }) => {
  await open(page)
  await page.route('**/artigos/a.rsc', (route) => route.abort())
  await go(page, '/artigos/a')
  await expect(page.getByRole('heading', { name: 'Artigo a' })).toBeVisible()
  await expect(page.locator('html')).not.toHaveAttribute('data-marca')
})

test('laço de redirect não trava a aba', async ({ page }) => {
  await open(page)
  const load = page.waitForNavigation()
  await go(page, '/laco/a')
  await expect(load).rejects.toThrow(/TOO_MANY_REDIRECTS/)
})

test('pousar o mouse busca antes; o clique aproveita sem pedir de novo', async ({ page }) => {
  await open(page)
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('.rsc')) requests.push(new URL(r.url()).pathname)
  })
  const link = page.getByRole('link', { name: 'ir /artigos/a', exact: true })
  const response = page.waitForResponse('**/artigos/a.rsc')
  await link.hover()
  await response
  await link.click()
  await expect(page).toHaveTitle('Artigo a')
  expect(requests).toEqual(['/artigos/a.rsc'])
  await stayed(page)
})

test('Live dentro de layout: HTML com o estado inicial; falha do servidor vai para as telas da rota', async ({
  page,
  request,
}) => {
  expect(await (await request.get('/ao-vivo/ok')).text()).toContain('Isolated room')

  await open(page)
  await page.getByRole('link', { name: 'ir /ao-vivo/ok', exact: true }).click()
  await expect(page.getByText('parte lenta pronta')).toBeVisible()
  await expect(page.getByText('Isolated room')).toBeVisible()
  await expect(page.getByText('Connected', { exact: true }).first()).toBeVisible()

  await page.getByRole('link', { name: 'ir /ao-vivo/sumiu', exact: true }).click()
  await expect(page.getByText('Esta página não existe.')).toBeVisible()
  await page.getByRole('link', { name: 'ir /ao-vivo/erro', exact: true }).click()
  await expect(page.getByText('erro raiz:')).toBeVisible()
  await expect(page.getByText('Live connection interrupted')).toHaveCount(0)
  await stayed(page)
})
