import type { Browser, Page } from '@playwright/test'
import { test, expect } from '@playwright/test'

// tests/fixtures/pages/parte: páginas iguais para todos com partes de cada pessoa (`personal()`), no navegador.
// O que não pode vazar entre pessoas, sob carga e em produção, está em tests/integration/rsc/personal-leak.test.ts.

/** Um navegador novo, com uma conta. */
async function person(browser: Browser, name: string, baseURL: string | undefined) {
  const context = await browser.newContext(baseURL ? { baseURL } : {})
  const { token } = await (await context.request.get('/api/__csrf')).json()
  const headers = { 'x-csrf-token': token, origin: baseURL ?? '' }
  const email = `${name}-${crypto.randomUUID().slice(0, 8)}@x.com`
  const created = await context.request.post('/api/auth/register', {
    data: { name, email, password: 'segredo123' },
    headers,
  })
  expect(created.status()).toBe(201)
  return { context, page: await context.newPage() }
}
const who = (page: Page, place: string) => page.getByTestId(`quem-${place}`)

/** Os pedidos das partes pessoais feitos pela página. */
function partRequests(page: Page): string[] {
  const urls: string[] = []
  page.on('request', (request) => {
    const { pathname, search } = new URL(request.url())
    if (pathname.endsWith('.parts.rsc')) urls.push(pathname + search)
  })
  return urls
}

test('cada pessoa vê a própria parte, que vem no mesmo pedido da página e nunca pode ser guardada', async ({
  browser,
  page: anonymous,
  baseURL,
}) => {
  const ana = await person(browser, 'Ana', baseURL)
  const bia = await person(browser, 'Bia', baseURL)
  const asked = partRequests(ana.page)
  const response = await ana.page.goto('/parte?q=verde')
  await bia.page.goto('/parte')
  await anonymous.goto('/parte')
  for (const place of ['moldura', 'pagina']) {
    await expect(who(ana.page, place)).toHaveText('Ana, cesta 0, busca verde')
    await expect(who(bia.page, place)).toHaveText('Bia, cesta 0, busca ')
    await expect(who(anonymous, place)).toHaveText('ninguém, cesta 0, busca ')
  }
  await expect(ana.page.getByTestId('arriscada')).toHaveText('inteira')
  expect(response?.headers()['cache-control']).toBe('private, no-store')
  expect(response?.headers().etag).toBeUndefined()
  expect(asked).toEqual([])
  await ana.context.close()
  await bia.context.close()
})

test('sem JavaScript, e para um robô, fica o `fallback`, que é um link que funciona', async ({ browser, baseURL }) => {
  const { context } = await person(browser, 'Ana', baseURL)
  const plain = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) })
  await plain.addCookies(await context.cookies())
  const page = await plain.newPage()
  await page.goto('/parte')
  await expect(page.getByTestId('titulo')).toHaveText('Loja')
  await expect(page.getByTestId('espera-pagina')).toHaveText('carregando')
  await expect(page.getByText('Ana')).toHaveCount(0)
  await page.getByTestId('espera-moldura').click()
  await expect(page).toHaveURL(/\/entrar$/)

  // O HTML em si: o que é da pessoa só existe dentro de <script>, depois da página.
  const html = await (await context.request.get('/parte')).text()
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
  expect(markup).toContain('data-testid="espera-moldura"')
  expect(markup).not.toContain('Ana')
  expect(html).toContain('Ana, cesta 0')
  await plain.close()
  await context.close()
})

test('navegar por link e voltar: a página chega e as partes vêm em outro pedido, com a busca', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await person(browser, 'Ana', baseURL)
  const asked = partRequests(page)
  await page.goto('/parte')
  await expect(who(page, 'pagina')).toHaveText('Ana, cesta 0, busca ')

  await page.getByRole('link', { name: 'parte: outra' }).click()
  await expect(page.getByTestId('titulo')).toHaveText('Outra')
  await expect(who(page, 'outra')).toHaveText('Ana, cesta 0, busca azul')
  // A da moldura não some no caminho e passa a mostrar a busca da página nova.
  await expect(who(page, 'moldura')).toHaveText('Ana, cesta 0, busca azul')
  expect(asked).toEqual(['/parte/outra.parts.rsc?q=azul'])

  await page.goBack()
  await expect(page.getByTestId('titulo')).toHaveText('Loja')
  await expect(who(page, 'pagina')).toHaveText('Ana, cesta 0, busca ')
  await expect(who(page, 'moldura')).toHaveText('Ana, cesta 0, busca ')
  await page.goForward()
  await expect(who(page, 'outra')).toHaveText('Ana, cesta 0, busca azul')
  expect(asked).toEqual(['/parte/outra.parts.rsc?q=azul', '/parte.parts.rsc', '/parte/outra.parts.rsc?q=azul'])

  const parts = await context.request.get('/parte.parts.rsc', { headers: { 'x-rsc-parts': '1' } })
  expect(parts.headers()['cache-control']).toBe('private, no-store')
  expect(await parts.text()).toContain('Ana, cesta 0')
  await context.close()
})

test('sair e entrar com a página aberta: o que era de quem saiu some na hora e chega o de quem está', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await person(browser, 'Ana', baseURL)
  await page.goto('/parte')
  await expect(who(page, 'pagina')).toHaveText('Ana, cesta 0, busca ')

  // Sai por outra aba. O pedido das partes fica preso: até ele voltar, a tela não pode mostrar a Ana.
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/*.parts.rsc', async (route) => {
    await held
    await route.continue()
  })
  const other = await context.newPage()
  await other.goto('/longa')
  const leave = await other.evaluate(async () => {
    const { token } = await (await fetch('/api/__csrf')).json()
    return (await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-csrf-token': token } })).status
  })
  expect(leave).toBe(200)
  await expect(page.getByTestId('espera-pagina')).toBeVisible()
  await expect(page.getByTestId('espera-moldura')).toBeVisible()
  await expect(page.getByText('Ana')).toHaveCount(0)
  release()
  await expect(who(page, 'pagina')).toHaveText('ninguém, cesta 0, busca ')
  await expect(who(page, 'moldura')).toHaveText('ninguém, cesta 0, busca ')
  await page.unroute('**/*.parts.rsc')

  // Outra pessoa entra pela outra aba.
  const enter = await other.evaluate(async () => {
    const { token } = await (await fetch('/api/__csrf')).json()
    const response = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'x-csrf-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Bia', email: `bia-${crypto.randomUUID()}@x.com`, password: 'segredo123' }),
    })
    return response.status
  })
  expect(enter).toBe(201)
  await expect(who(page, 'pagina')).toHaveText('Bia, cesta 0, busca ')
  await expect(page.getByText('Ana')).toHaveCount(0)
  await context.close()
})

test('login trocado em outra aba entre o HTML e o JavaScript: a parte que veio no HTML não é de quem está', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await person(browser, 'Ana', baseURL)
  // O HTML chega com a parte da Ana; o JavaScript fica preso enquanto a Bia entra por outra aba.
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'script') await held
    await route.continue()
  })
  await page.goto('/parte', { waitUntil: 'commit' })
  await expect(page.getByTestId('espera-pagina')).toBeVisible()
  const other = await context.newPage()
  await other.goto('/longa')
  const enter = await other.evaluate(async () => {
    const { token } = await (await fetch('/api/__csrf')).json()
    const headers = { 'x-csrf-token': token, 'content-type': 'application/json' }
    await fetch('/api/auth/logout', { method: 'POST', headers })
    const body = JSON.stringify({ name: 'Bia', email: `bia-${crypto.randomUUID()}@x.com`, password: 'segredo123' })
    return (await fetch('/api/auth/register', { method: 'POST', headers, body })).status
  })
  expect(enter).toBe(201)

  // A partir daqui, nada da Ana pode aparecer, nem por um instante.
  await page.evaluate(() => {
    const check = () => {
      const shown = [...document.querySelectorAll('[data-testid^="quem-"]')].map((part) => part.textContent)
      if (shown.some((text) => text.includes('Ana'))) Object.assign(window, { __sawAna: true })
    }
    new MutationObserver(check).observe(document, { childList: true, subtree: true, characterData: true })
  })
  release()
  await expect(who(page, 'pagina')).toHaveText('Bia, cesta 0, busca ')
  await expect(who(page, 'moldura')).toHaveText('Bia, cesta 0, busca ')
  expect(await page.evaluate(() => '__sawAna' in window)).toBe(false)
  await context.close()
})

test('a parte que falha, ou faz notFound(), deixa o `fallback` e não derruba a página nem a outra parte', async ({
  page,
}) => {
  for (const mode of ['falha', 'notfound']) {
    const response = await page.goto(`/parte?modo=${mode}`)
    expect(response?.status()).toBe(200)
    await expect(who(page, 'pagina')).toHaveText('ninguém, cesta 0, busca ')
    await expect(page.getByTestId('espera-arriscada')).toHaveText('sem a parte')
    await expect(page.getByTestId('titulo')).toHaveText('Loja')
    await expect(page.getByText('Algo deu errado')).toHaveCount(0)
  }
  // E se recupera: na página seguinte a mesma parte aparece.
  await page.getByRole('link', { name: 'parte: início' }).click()
  await expect(page.getByTestId('arriscada')).toHaveText('inteira')
})

test('a parte que demora não segura a página nem as outras partes', async ({ page }) => {
  // A espera dura 1,2 s. Com a máquina ocupada, quem olha de fora pode chegar depois dela: a própria página anota
  // se houve um momento com o título e a outra parte na tela e a parte lenta ainda esperando.
  await page.addInitScript(() => {
    const text = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent
    const look = () => {
      const others = text('titulo') === 'Loja' && text('quem-pagina') === 'ninguém, cesta 0, busca '
      if (others && text('espera-arriscada')) (window as { sawWait?: boolean }).sawWait = true
    }
    new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true })
  })
  await page.goto('/parte?modo=lenta', { waitUntil: 'commit' })
  await expect(page.getByTestId('arriscada')).toHaveText('inteira')
  await expect(page.getByTestId('titulo')).toHaveText('Loja')
  await expect(who(page, 'pagina')).toHaveText('ninguém, cesta 0, busca ')
  expect(await page.evaluate(() => (window as { sawWait?: boolean }).sawWait)).toBe(true)
})

test('redirect() numa parte leva à outra página, no carregamento e na navegação', async ({ page }) => {
  await page.goto('/parte?modo=redirect')
  await expect(page).toHaveURL(/\/parte\/outra$/)
  await expect(page.getByTestId('titulo')).toHaveText('Outra')

  await page.goto('/parte')
  await expect(page.getByTestId('arriscada')).toHaveText('inteira')
  await page.evaluate(() => window.__rscRouter?.navigate(new URL('/parte?modo=redirect', location.href)))
  await expect(page).toHaveURL(/\/parte\/outra$/)
  await expect(who(page, 'outra')).toHaveText('ninguém, cesta 0, busca ')
})

test('a ação que grava um cookie atualiza a parte, e entrar pela API na mesma aba também', async ({ page }) => {
  const asked = partRequests(page)
  await page.goto('/parte')
  await expect(who(page, 'pagina')).toHaveText('ninguém, cesta 0, busca ')
  await page.getByRole('button', { name: 'Pôr na cesta' }).click()
  await expect(who(page, 'pagina')).toHaveText('ninguém, cesta 1, busca ')
  await expect(who(page, 'moldura')).toHaveText('ninguém, cesta 1, busca ')

  const before = asked.length
  const created = await page.evaluate(async () => {
    const body = JSON.stringify({ name: 'Caio', email: `caio-${crypto.randomUUID()}@x.com`, password: 'segredo123' })
    return (
      await fetch('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    ).status
  })
  expect(created).toBe(201)
  await expect(who(page, 'pagina')).toHaveText('Caio, cesta 1, busca ')
  expect(asked.length).toBeGreaterThan(before)
})

test('página com `cache = false`: a mesma parte sai no lugar, no HTML, sem outro pedido', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await person(browser, 'Ana', baseURL)
  const asked = partRequests(page)
  const html = await (await context.request.get('/parte/propria?q=1')).text()
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
  expect(markup).toContain('Ana, cesta 0, busca 1')
  expect(markup).not.toContain('espera-propria')
  await page.goto('/parte/propria')
  await expect(who(page, 'propria')).toHaveText('Ana, cesta 0, busca ')
  await expect(who(page, 'moldura')).toHaveText('Ana, cesta 0, busca ')
  // Daqui para uma página guardada, sem recarregar: aí sim as partes vêm num pedido.
  await page.waitForFunction(() => window.__rscRouter !== undefined)
  await page.evaluate(() => window.__rscRouter?.navigate(new URL('/parte', location.href)))
  await expect(page.getByTestId('titulo')).toHaveText('Loja')
  await expect(who(page, 'pagina')).toHaveText('Ana, cesta 0, busca ')
  expect(asked).toEqual(['/parte.parts.rsc'])
  await context.close()
})
