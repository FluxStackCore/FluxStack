import type { APIRequestContext, Page } from '@playwright/test'
import { test, expect } from '@playwright/test'

// Páginas em tests/fixtures/pages/acoes, no app real (servidor `rsc` do playwright.config).
const unique = (name: string) => `${name}-${crypto.randomUUID().slice(0, 8)}`

/** Abre a página e espera a hidratação; a marca some se ela recarregar. */
async function open(page: Page) {
  await page.goto('/acoes')
  await expect(async () => {
    await page.getByTestId('raiz').click()
    await expect(page.getByTestId('raiz')).not.toHaveText('raiz: 0', { timeout: 200 })
  }).toPass()
  await page.evaluate(() => {
    document.documentElement.dataset.marca = 'sim'
  })
}
const stayed = (page: Page) => expect(page.locator('html')).toHaveAttribute('data-marca', 'sim')
const fromServer = (page: Page) => page.getByTestId('no-servidor')
const result = (page: Page) => page.getByTestId('resultado')

/** Anota os pedidos de página feitos pelo navegador. */
function traffic(page: Page) {
  const seen: string[] = []
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.endsWith('.rsc')) seen.push(`${r.method()} ${new URL(r.url()).pathname}`)
  })
  return seen
}

async function fill(page: Page, form: 'otimista' | 'simples', item: string, wait = 0) {
  await page.getByLabel(`item ${form}`).fill(item)
  await page.getByLabel(`espera ${form}`).fill(String(wait))
  await page
    .locator('form', { has: page.getByLabel(`item ${form}`) })
    .getByTestId('enviar')
    .click()
}

test.describe('com JavaScript', () => {
  test('mostra na hora, confirma e atualiza a página, numa ida só', async ({ page }) => {
    await open(page)
    const seen = traffic(page)
    const item = unique('rápido')
    await fill(page, 'otimista', item, 800)
    await expect(page.getByTestId('itens')).toContainText(`${item} (enviando)`)
    await expect(page.getByRole('button', { name: 'enviando' })).toBeVisible()
    await expect(fromServer(page)).toContainText(item)
    await expect(page.getByTestId('itens')).not.toContainText('(enviando)')
    await expect(page.getByTestId('estado-otimista')).toHaveText('adicionados: 1')
    expect(seen).toEqual(['POST /acoes.rsc'])
    await stayed(page)
  })

  test('erro de validação volta como estado', async ({ page }) => {
    await open(page)
    await fill(page, 'simples', 'x')
    await expect(page.getByTestId('estado-simples')).toHaveText('Pelo menos 2 letras')
  })

  test('várias seguidas: nenhuma se perde', async ({ page }) => {
    await open(page)
    const items = [unique('a'), unique('b'), unique('c')]
    // As outras saem antes de esta terminar: no fim de uma ação o React limpa o formulário, com o que já foi digitado.
    await fill(page, 'otimista', items[0]!, 4000)
    await fill(page, 'otimista', items[1]!, 100)
    await fill(page, 'simples', items[2]!, 0)
    for (const item of items) await expect(fromServer(page)).toContainText(item)
    await expect(page.getByTestId('estado-otimista')).toHaveText('adicionados: 2')
    await expect(page.getByTestId('estado-simples')).toHaveText('adicionados: 1')
  })

  test('ação declarada na página usa o valor capturado', async ({ page }) => {
    await open(page)
    await page.getByRole('button', { name: 'capturada' }).click()
    await expect(fromServer(page)).toContainText('capturado true')
    await stayed(page)
  })

  test('redirect: página de destino na mesma resposta, cookie gravado, voltar funciona', async ({ page, context }) => {
    await open(page)
    const seen = traffic(page)
    await page.getByRole('button', { name: 'redirecionar' }).click()
    await expect(page.getByRole('heading', { name: 'Destino' })).toBeVisible()
    await expect(page).toHaveURL('/acoes/destino?de=acao')
    // O mouse pode parar num link do menu, que busca a página dele antes do clique.
    expect(seen.filter((request) => request.includes('/acoes'))).toEqual(['POST /acoes.rsc'])
    const cookie = (await context.cookies()).find(({ name }) => name === 'foi')
    expect(cookie).toMatchObject({ value: 'sim', httpOnly: true, sameSite: 'Lax' })
    await stayed(page)
    await page.goBack()
    await expect(page.getByRole('heading', { name: 'Ações' })).toBeVisible()
  })

  test('chamada direta: tipos do React, requisição, erro e notFound()', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'visto', value: 'ontem', url: baseURL! }])
    await open(page)
    await page.getByRole('button', { name: 'echo' }).click()
    await expect(result(page)).toHaveText('Map 0')
    await page.getByRole('button', { name: 'whoAmI' }).click()
    await expect(result(page)).toHaveText('{"visto":"ontem","ip":true,"path":"/acoes","user":null}')
    for (const name of ['explode', 'unserializable']) {
      await page.getByRole('button', { name }).click()
      await expect(result(page)).toContainText('erro: ')
    }
    await page.getByRole('button', { name: 'vanish' }).click()
    await expect(page.getByRole('heading', { name: '404' })).toBeVisible()
    await stayed(page)
  })

  test('erro num formulário cai na tela de erro da pasta', async ({ page }) => {
    await open(page)
    await page.getByRole('button', { name: 'quebrar formulário' }).click()
    await expect(page.getByTestId('erro-raiz')).toBeVisible()
  })

  test('sem rede: o texto fica, e o envio só se repete quando a pessoa manda', async ({ page, context }) => {
    await open(page)
    const seen = traffic(page)
    const item = unique('sem rede')
    await context.setOffline(true)
    await fill(page, 'simples', item)
    await expect(page.getByRole('alert')).toContainText('o servidor não respondeu')
    await expect(page.getByLabel('item simples')).toHaveValue(item)
    await context.setOffline(false)
    expect(seen.filter((request) => request.startsWith('POST'))).toEqual(['POST /acoes.rsc'])
    await page.getByRole('button', { name: 'Enviar de novo' }).click()
    await expect(fromServer(page)).toContainText(item)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await stayed(page)
  })

  test('navegar durante uma ação lenta não espera por ela, e a página nova recebe o dado', async ({ page }) => {
    await open(page)
    const item = unique('lento')
    await fill(page, 'simples', item, 3000)
    await page.getByRole('link', { name: 'ir /acoes/destino', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Destino' })).toBeVisible({ timeout: 2000 })
    await expect(fromServer(page)).not.toContainText(item)
    await expect(fromServer(page)).toContainText(item)
    await expect(page).toHaveURL('/acoes/destino')
    await stayed(page)
  })

  test('página pré-carregada antes da ação não aparece velha', async ({ page }) => {
    await open(page)
    const link = page.getByRole('link', { name: 'ir /acoes/destino', exact: true })
    const early = page.waitForResponse('**/acoes/destino.rsc')
    await link.focus()
    await early
    const item = unique('novo')
    await fill(page, 'simples', item)
    await expect(fromServer(page)).toContainText(item)
    await link.click()
    await expect(page.getByRole('heading', { name: 'Destino' })).toBeVisible()
    await expect(fromServer(page)).toContainText(item)
  })
})

test.describe('sem JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('envia, mostra o estado e a página já atualizada', async ({ page }) => {
    await page.goto('/acoes')
    const item = unique('sem-js')
    await fill(page, 'simples', item)
    await expect(page.getByTestId('estado-simples')).toHaveText('adicionados: 1')
    await expect(fromServer(page)).toContainText(item)
    await fill(page, 'simples', 'x')
    await expect(page.getByTestId('estado-simples')).toHaveText('Pelo menos 2 letras')
  })

  test('formulário dentro de <LivePage> aparece e funciona', async ({ page }) => {
    await page.goto('/acoes/ao-vivo')
    await expect(page.getByText('Conectando ao Live')).toBeHidden()
    await fill(page, 'simples', unique('live'))
    await expect(page.getByTestId('estado-simples')).toHaveText('adicionados: 1')
  })

  test('redirect sai com 303 e cookie; valor capturado e erro também funcionam', async ({ page }) => {
    await page.goto('/acoes')
    const answer = page.waitForResponse((r) => r.request().method() === 'POST')
    await page.getByRole('button', { name: 'redirecionar' }).click()
    expect((await answer).status()).toBe(303)
    await expect(page).toHaveURL('/acoes/destino?de=acao')
    expect((await page.context().cookies()).some(({ name }) => name === 'foi')).toBe(true)
    await page.goto('/acoes')
    await page.getByRole('button', { name: 'capturada' }).click()
    await expect(fromServer(page)).toContainText('capturado true')
    await page.getByRole('button', { name: 'quebrar formulário' }).click()
    await expect(page.getByTestId('erro-raiz')).toBeVisible()
  })
})

test.describe('segurança', () => {
  const decodeQuotes = (text: string) => text.replaceAll('&quot;', '"')
  async function find(request: APIRequestContext) {
    const html = await (await request.get('/acoes')).text()
    const file = /&quot;id&quot;:&quot;([^&]*)#add&quot;/.exec(html)![1]!
    return { html, id: (name: string) => `${file}#${name}` }
  }
  const call = (request: APIRequestContext, origin: string, id: string, data: string | Buffer, headers = {}) =>
    request.post('/acoes.rsc', {
      data,
      headers: {
        origin,
        'content-type': 'text/plain;charset=UTF-8',
        'x-rsc-action': id,
        cookie: 'XSRF-TOKEN=t',
        'x-csrf-token': 't',
        ...headers,
      },
    })

  test('o valor capturado e o código do servidor não vão no HTML', async ({ request }) => {
    const { html } = await find(request)
    expect(html).toContain('addCaptured')
    expect(html).not.toContain('VALOR-CAPTURADO')
    expect(html).not.toContain('SOMENTE-NO-SERVIDOR')
    const token = (await request.storageState()).cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value
    expect(html).not.toContain(token)
  })

  test('outra origem não executa, com ou sem token', async ({ request, baseURL }) => {
    const { html, id } = await find(request)
    const item = unique('csrf')
    const hidden = Object.fromEntries(
      [
        ...html
          .split('data-testid="simples"')[1]!
          .split('</form>')[0]!
          .matchAll(/type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g),
      ].map((m) => [m[1]!, decodeQuotes(m[2] ?? '')]),
    )
    const form = (headers: Record<string, string>) =>
      request.post('/acoes', { multipart: { ...hidden, item }, headers })
    const foreign: Record<string, string>[] = [
      {},
      { origin: 'https://mau.com' },
      { origin: 'null' },
      { origin: baseURL!, 'sec-fetch-site': 'cross-site' },
    ]
    for (const headers of foreign) expect((await form(headers)).status()).toBe(400)
    expect((await call(request, 'https://mau.com', id('echo'), '[]')).status()).toBe(403)
    expect((await call(request, baseURL!, id('echo'), '[]', { 'x-csrf-token': '' })).status()).toBe(400)
    expect(await (await request.get('/acoes')).text()).not.toContain(item)
    expect((await form({ origin: baseURL! })).status()).toBe(200)
    expect(await (await request.get('/acoes')).text()).toContain(item)
  })

  test('ação desconhecida: 404 sem nomes nem caminhos', async ({ request, baseURL }) => {
    const { id } = await find(request)
    for (const bad of [
      id('naoExiste'),
      'abc#def',
      '#',
      '__proto__#x',
      'constructor#constructor',
      '../../.env#x',
      '$$decode-client:a#b',
    ]) {
      const response = await call(request, baseURL!, bad, '[]')
      expect(response.status()).toBe(404)
      expect(await response.text()).toBe('Esta página está desatualizada. Recarregue e tente de novo.')
    }
  })

  test('argumentos hostis: recusa e o servidor continua de pé', async ({ request, baseURL }) => {
    const { id } = await find(request)
    const deep = (open: string, close: string) => open.repeat(200_000) + close.repeat(200_000)
    for (const body of [
      '',
      '{',
      '{"a":1}',
      '["$99"]',
      '["$h1"]',
      '["$Q1"]',
      '["$1:__proto__:constructor"]',
      '[{"then":"$1"}]',
      `["$n${'9'.repeat(100_000)}"]`,
      '['.repeat(500_000),
      deep('[', ']'),
      `[${'{"a":'.repeat(100_000)}1${'}'.repeat(100_000)}]`,
    ]) {
      expect((await call(request, baseURL!, id('echo'), body)).status(), body.slice(0, 40)).toBe(400)
    }
    const proto = await call(request, baseURL!, id('whoAmI'), '[{"__proto__":{"user":"admin"}}]')
    expect(await proto.text()).toContain('\\"user\\":null')
    expect((await request.get('/acoes')).status()).toBe(200)
  })

  test('redirect() só vai para http(s)', async ({ page }) => {
    await open(page)
    await page.getByLabel('destino').fill('javascript:document.body.dataset.xss="sim"')
    // O Live também manda POST, em segundo plano.
    const answer = page.waitForResponse((r) => r.request().method() === 'POST' && !r.url().includes('/api/'))
    await page.getByRole('button', { name: 'redirecionar' }).click()
    expect((await answer).status()).toBe(500)
    await expect(page.getByTestId('erro-raiz')).toBeVisible()
    await expect(page.locator('body')).not.toHaveAttribute('data-xss')
  })

  test('tamanho, formato e cache', async ({ request, baseURL }) => {
    const { id } = await find(request)
    expect((await call(request, baseURL!, id('echo'), JSON.stringify(['x'.repeat(1_100_000)]))).status()).toBe(413)
    expect((await call(request, baseURL!, id('echo'), '[]', { 'content-type': 'application/json' })).status()).toBe(415)
    const response = await call(request, baseURL!, id('echo'), '["oi"]')
    expect(response.headers()['cache-control']).toBe('private, no-store')
  })
})
