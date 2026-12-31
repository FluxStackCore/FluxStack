import type { Browser, Page } from '@playwright/test'
import { test, expect } from '@playwright/test'

// tests/fixtures/pages/pessoal: página com `cache = false`, no app real (servidor `rsc` do playwright.config).

/** Um navegador novo, com uma conta. */
async function person(browser: Browser, name: string, baseURL: string | undefined) {
  const context = await browser.newContext(baseURL ? { baseURL } : {})
  const { token } = await (await context.request.get('/api/__csrf')).json()
  const origin = { 'x-csrf-token': token, origin: baseURL ?? '' }
  const post = (path: string, data: object = {}) => context.request.post(path, { data, headers: origin })
  const email = `${name}-${crypto.randomUUID().slice(0, 8)}@x.com`
  expect((await post('/api/auth/register', { name, email, password: 'segredo123' })).status()).toBe(201)
  return { context, page: await context.newPage() }
}
const field = (page: Page, id: string) => page.getByTestId(id)
async function shows(page: Page, name: string) {
  for (const id of ['moldura', 'nome', 'devagar']) await expect(field(page, id)).toHaveText(name)
}

test('mostra quem pediu, com cookie, busca e título, e nunca pode ser guardada', async ({ browser, baseURL }) => {
  const { context, page } = await person(browser, 'Ana', baseURL)
  await context.addCookies([{ name: 'tema', value: 'escuro', url: baseURL ?? '' }])
  const response = await page.goto('/pessoal?q=azul')
  await shows(page, 'Ana')
  await expect(page).toHaveTitle('Conta de Ana')
  await expect(field(page, 'tema')).toHaveText('escuro')
  await expect(field(page, 'busca')).toHaveText('azul')
  const rsc = await context.request.get('/pessoal.rsc')
  for (const headers of [response?.headers(), rsc.headers()]) {
    expect(headers?.['cache-control']).toBe('private, no-store')
    expect(headers?.etag).toBeUndefined()
  }
  await context.close()
})

test('pessoas pedindo ao mesmo tempo recebem só o que é delas', async ({ browser, request, baseURL }) => {
  const people = await Promise.all(['Ana', 'Bia', 'Caio'].map((name) => person(browser, name, baseURL)))
  const names = ['Ana', 'Bia', 'Caio']
  const clients = [...people.map(({ context }) => context.request), request]
  await Promise.all(
    Array.from({ length: 60 }, async (_, i) => {
      const who = i % clients.length
      const body = await (await clients[who]!.get(i % 3 ? '/pessoal' : '/pessoal.rsc')).text()
      const mine = names[who] ?? 'ninguém'
      expect(body).toContain(mine)
      for (const other of names) if (other !== mine) expect(body, `${mine} recebeu ${other}`).not.toContain(other)
    }),
  )
  await Promise.all(people.map(({ context }) => context.close()))
})

test('sem `cache = false`, currentUser() falha para todos, logados ou não', async ({ browser, request, baseURL }) => {
  const { context } = await person(browser, 'Ana', baseURL)
  for (const client of [context.request, request]) {
    const response = await client.get('/indevida')
    expect(response.status()).toBe(500)
    expect(await response.text()).not.toContain('Ana</p>')
  }
  await context.close()
})

test('redirect sai antes do envio, no carregamento e na navegação', async ({ page, request }) => {
  const response = await request.get('/pessoal?exige=1', { maxRedirects: 0 })
  expect([response.status(), response.headers().location]).toEqual([307, '/'])
  const rsc = await request.get('/pessoal.rsc?exige=1')
  expect([rsc.status(), rsc.headers()['x-rsc-redirect']]).toEqual([204, '/'])
  await page.goto('/pessoal?exige=1')
  await expect(page).toHaveURL(/\/$/)
})

test('sair em outro lugar tira da tela o que era da pessoa; voltar e avançar não trazem de novo', async ({
  browser,
  baseURL,
}) => {
  const { context, page } = await person(browser, 'Ana', baseURL)
  await page.goto('/pessoal')
  await shows(page, 'Ana')
  // Buscada antes do clique, ainda como Ana.
  await page.goto('/longa')
  await page.evaluate(() => window.__rscRouter?.prefetch(new URL('/pessoal', location.href)))
  const other = await context.newPage()
  await other.goto('/pessoal')
  await shows(other, 'Ana')

  // Sai por uma terceira aba.
  const third = await context.newPage()
  await third.goto('/longa')
  const status = await third.evaluate(async () => {
    const { token } = await (await fetch('/api/__csrf')).json()
    return (await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-csrf-token': token } })).status
  })
  expect(status).toBe(200)
  await shows(other, 'ninguém')
  await page.evaluate(() => window.__rscRouter?.navigate(new URL('/pessoal', location.href)))
  await shows(page, 'ninguém')
  const ready = () => page.waitForFunction(() => window.__rscRouter !== undefined)
  for (const move of ['goBack', 'goBack', 'goForward', 'goForward'] as const) {
    await page[move]()
    await ready()
    await expect(page.getByText('Ana', { exact: true })).toHaveCount(0)
  }
  await shows(page, 'ninguém')
  await context.close()
})

test('a ação que desloga já devolve a página sem a pessoa, com e sem JavaScript', async ({ browser, baseURL }) => {
  for (const javaScriptEnabled of [true, false]) {
    const { context } = await person(browser, 'Ana', baseURL)
    const cookies = await context.cookies()
    const plain = await browser.newContext({ javaScriptEnabled, ...(baseURL ? { baseURL } : {}) })
    await plain.addCookies(cookies)
    const page = await plain.newPage()
    await page.goto('/pessoal')
    await expect(field(page, 'nome')).toHaveText('Ana')
    await page.getByRole('button', { name: 'Sair' }).click()
    await expect(field(page, 'nome')).toHaveText('ninguém')
    await plain.close()
    await context.close()
  }
})
