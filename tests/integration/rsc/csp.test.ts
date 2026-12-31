// As páginas em produção, num Chrome de verdade, com uma Content-Security-Policy sem 'unsafe-eval'.
import { existsSync } from 'fs'
import { chromium, type Browser, type Page } from '@playwright/test'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startProductionServer, type ProductionServer } from '../../fixtures/production-server'

// Sem o Chromium do Playwright (`bunx playwright install chromium`) não há como testar.
const installed = existsSync(chromium.executablePath())
if (!installed) console.warn('[csp] Chromium do Playwright não instalado: testes pulados')

/** A do guia (LLMD/resources/deploy.md). O payload das páginas vai em `<script>` no HTML: daí o 'unsafe-inline'. */
const POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "object-src 'none'; base-uri 'self'"

let server: ProductionServer
let browser: Browser

beforeAll(async () => {
  if (!installed) return
  server = await startProductionServer()
  browser = await chromium.launch()
}, 240_000)
afterAll(async () => {
  await browser?.close()
  await server?.stop()
})

/** Abre com a CSP no documento, como um proxy a poria, e anota o que ela bloquear. */
async function open(path: string): Promise<{ page: Page; problems: string[] }> {
  const page = await browser.newPage()
  const problems: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text())
  })
  page.on('pageerror', (error) => problems.push(error.message))
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue()
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': POLICY } })
  })
  await page.goto(server.base + path)
  await page.waitForFunction(() => window.__rscRouter) // o JavaScript da página já roda
  return { page, problems }
}

describe.runIf(installed)('CSP sem unsafe-eval', () => {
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

  it('Live por SSE', async () => {
    const { page, problems } = await open('/ao-vivo/bom')
    const [sent] = await Promise.all([
      page.waitForRequest('**/api/live/sse/send'),
      page.getByRole('button', { name: 'Increase Isolated room' }).click(),
    ])
    expect(sent.method()).toBe('POST')
    await page.getByText('Connected', { exact: true }).first().waitFor()
    expect(problems).toEqual([])
  }, 60_000)
})
