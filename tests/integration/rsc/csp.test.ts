// Os dois modos em produção, num Chrome de verdade, com a Content-Security-Policy de SECURITY_CSP=padrao.
import { existsSync } from 'fs'
import { chromium, type Browser, type Page } from '@playwright/test'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startProductionServer, type ProductionServer } from '../../fixtures/production-server'

// Sem o Chromium do Playwright (`bunx playwright install chromium`) não há como testar.
const installed = existsSync(chromium.executablePath())
if (!installed) console.warn('[csp] Chromium do Playwright não instalado: testes pulados')

let server: ProductionServer
let spa: ProductionServer
let browser: Browser

beforeAll(async () => {
  if (!installed) return
  const env = { SECURITY_CSP: 'padrao', SWAGGER_ENABLED: 'true' }
  server = await startProductionServer(env)
  spa = await startProductionServer(env, { spa: true })
  browser = await chromium.launch()
}, 240_000)
afterAll(async () => {
  await browser?.close()
  await server?.stop()
  await spa?.stop()
})

/** Abre a página e anota o que a política bloquear. */
async function open(
  path: string,
  { base } = server,
  prepare?: (page: Page) => Promise<void>,
): Promise<{ page: Page; problems: string[] }> {
  const page = await browser.newPage()
  await prepare?.(page)
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  const response = await page.goto(base + path)
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'")
  if (base === server.base) await page.waitForFunction(() => window.__rscRouter) // o JavaScript da página já roda
  return { page, problems }
}

/** Abre a documentação sem rede para fora e testa por ela uma rota que grava. */
async function tryDocs({ base }: ProductionServer): Promise<void> {
  const context = await browser.newContext()
  const outside: string[] = []
  await context.route(
    (url) => url.origin !== base,
    (route) => {
      outside.push(route.request().url())
      return route.abort()
    },
  )
  const page = await context.newPage()
  const problems: string[] = []
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  page.on('pageerror', (error) => problems.push(error.message))
  const response = await page.goto(`${base}/swagger`)
  expect(response?.headers()['content-security-policy']).toContain("default-src 'self'")
  const route = page.locator('.opblock-post', { hasText: '/api/auth/logout' }).first()
  await route.locator('.opblock-summary-control').click()
  const [answer] = await Promise.all([
    page.waitForResponse('**/api/auth/logout'),
    route.getByRole('button', { name: 'Execute' }).click(),
  ])
  expect(answer.status()).toBe(401) // com o token CSRF: sem ele, 400. 401 é a rota: sair sem ter entrado
  expect(problems.filter((text) => !text.includes('401'))).toEqual([])
  expect(outside).toEqual([])
  await context.close()
}

/** Cria uma conta com o `fetch` da própria página, que põe o token CSRF. */
const signUp = (page: Page, name: string) =>
  page.evaluate(async (name) => {
    const body = JSON.stringify({ name, email: `${name}-${Date.now()}@x.com`, password: 'segredo123' })
    const headers = { 'content-type': 'application/json' }
    return (await fetch('/api/auth/register', { method: 'POST', headers, body })).status
  }, name)

describe.runIf(installed)('CSP com páginas no servidor', () => {
  it('a política vale: `new Function` é bloqueado', async () => {
    const { page } = await open('/pedidos')
    // No `evaluate` direto o DevTools libera o eval; no `setTimeout` vale a regra da página.
    const run = page.evaluate(
      () =>
        new Promise((done) =>
          setTimeout(() => {
            try {
              done(new Function('return "rodou"')())
            } catch (error) {
              done((error as Error).name)
            }
          }),
        ),
    )
    expect(await run).toBe('EvalError')
  }, 60_000)

  it('/swagger abre sem internet, e o botão de testar funciona', () => tryDocs(server), 60_000)

  it('Server Action e formulário', async () => {
    const { page, problems } = await open('/acoes')
    await page.getByLabel('item simples').fill('com-csp')
    await page.getByTestId('simples').getByTestId('enviar').click()
    await page.getByTestId('estado-simples').getByText('adicionados: 1').waitFor()
    expect(problems).toEqual([])
  }, 60_000)

  it('gravação pela API, e de novo depois de o cookie sumir', async () => {
    const { page, problems } = await open('/pedidos')
    const button = page.getByRole('button', { name: 'gravar' })
    await button.click()
    await page.getByText('gravar 401').waitFor() // 401 é a rota: sair sem ter entrado
    await page.context().clearCookies()
    const [answer] = await Promise.all([page.waitForResponse('**/api/auth/logout'), button.click()])
    expect(answer.status()).toBe(401)
    expect(problems.filter((text) => !text.includes('401'))).toEqual([])
  }, 60_000)

  it("sem 'unsafe-inline' em style-src, a tela 404 padrão e as do Live continuam iguais", async () => {
    const strict = (page: Page) =>
      page.route('**/*', async (route) => {
        if (route.request().resourceType() !== 'document') return route.continue()
        const response = await route.fetch()
        const policy = response.headers()['content-security-policy'] ?? ''
        const headers = {
          ...response.headers(),
          'content-security-policy': policy.replace("style-src 'self' 'unsafe-inline'", "style-src 'self'"),
        }
        return route.fulfill({ response, headers })
      })
    const missing = await open('/nao/existe', server, strict)
    const look = await missing.page.getByRole('heading', { name: '404' }).evaluate((title) => {
      const [text, box] = [getComputedStyle(title), getComputedStyle(title.parentElement as Element)]
      return [text.fontSize, text.color, box.display, box.justifyContent]
    })
    expect(look).toEqual(['60px', 'rgb(255, 255, 255)', 'flex', 'center'])
    expect(missing.problems.filter((text) => !text.includes('404'))).toEqual([])
    const live = await open('/ao-vivo/bom', server, strict)
    expect(live.problems).toEqual([])
  }, 60_000)

  it('Live por SSE', async () => {
    const { page, problems } = await open('/ao-vivo/bom')
    const [sent] = await Promise.all([
      page.waitForRequest('**/api/live/sse/send'),
      page.getByRole('button', { name: 'Aumentar Sala isolada' }).click(),
    ])
    expect(sent.method()).toBe('POST')
    await page.getByText('Conectado', { exact: true }).first().waitFor()
    expect(problems).toEqual([])
  }, 60_000)

  it('login e a parte de cada pessoa (`personal()`)', async () => {
    const { page, problems } = await open('/parte')
    await page.getByTestId('quem-pagina').getByText('ninguém').waitFor()
    expect(await signUp(page, 'Ana')).toBe(201)
    await page.goto(`${server.base}/parte?q=verde`)
    await page.getByTestId('quem-pagina').getByText('Ana, cesta 0, busca verde').waitFor()
    await page.getByRole('button', { name: 'Pôr na cesta' }).click()
    await page.getByTestId('quem-pagina').getByText('Ana, cesta 1').waitFor()
    expect(problems).toEqual([])
  }, 60_000)
})

describe.runIf(installed)('CSP no SPA', () => {
  it('/swagger abre sem internet, e o botão de testar funciona', () => tryDocs(spa), 60_000)

  it('nem um <script> no HTML roda', async () => {
    const { page } = await open('/', spa)
    const blocked = page.waitForEvent('console', (message) => /Content Security Policy/.test(message.text()))
    await page.evaluate(() => {
      const script = document.createElement('script')
      script.textContent = 'window.rodou = true'
      document.body.append(script)
    })
    expect((await blocked).text()).toContain('inline')
    expect(await page.evaluate(() => 'rodou' in window)).toBe(false)
  }, 60_000)

  it('login, Live por SSE e formulário do Live', async () => {
    const { page, problems } = await open('/', spa)
    await page.getByRole('heading').first().waitFor()
    expect(await signUp(page, 'Bia')).toBe(201)
    const live = page.waitForResponse('**/api/live/sse')
    await page.goto(`${spa.base}/shared-counter`)
    expect((await live).status()).toBe(200)
    await page.getByText('Conectado').first().waitFor()
    await page.getByRole('button', { name: 'Aumentar' }).click()
    await page.goto(`${spa.base}/form`)
    const saved = page.waitForRequest((request) => request.postData()?.includes('com política') === true)
    await page.getByRole('textbox').nth(1).fill('com política')
    await saved
    expect(problems).toEqual([])
  }, 60_000)
})
