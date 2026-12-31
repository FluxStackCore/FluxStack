// A demonstração /auth em produção, num Chrome de verdade, nos dois modos (#176). Os tokens do DevAuthProvider não
// valem ali: a tela não os oferece, e a conexão Live entra com a conta de quem entrou no site.
import { existsSync } from 'fs'
import { chromium, type Browser, type Page } from '@playwright/test'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LiveConnection } from '@fluxstack/live-client'
import { startProductionServer, type ProductionServer } from '../../fixtures/production-server'

// Sem o Chromium do Playwright (`bunx playwright install chromium`) não há como testar.
const installed = existsSync(chromium.executablePath())
if (!installed && process.env.CI) throw new Error('[auth-demo] o CI precisa do Chromium do Playwright')
if (!installed) console.warn('[auth-demo] Chromium do Playwright não instalado: testes pulados')

let ssr: ProductionServer
let spa: ProductionServer
let browser: Browser

beforeAll(async () => {
  if (!installed) return
  // As páginas do modelo, e não as de tests/fixtures/pages: a /auth em teste é a que vai para os projetos.
  ssr = await startProductionServer({}, { pages: 'app/client/src/pages' })
  spa = await startProductionServer({}, { spa: true })
  browser = await chromium.launch()
}, 240_000)
afterAll(async () => {
  await browser?.close()
  await ssr?.stop()
  await spa?.stop()
})

const TOKENS = ['admin-token', 'user-token', 'mod-token']
const locked = (page: Page) => page.getByRole('heading', { name: 'Painel de admin trancado' })
const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text })

/** Abre /auth e espera o servidor recusar o painel: a tela já responde, e a conexão está aberta e anônima. */
async function open({ base }: ProductionServer): Promise<{ page: Page; html: string }> {
  const page = await browser.newPage({ baseURL: base })
  const response = await page.goto('/auth')
  const html = (await response?.text()) ?? ''
  await locked(page).waitFor()
  await status(page, 'Anônimo').waitFor()
  return { page, html }
}

async function offersNoToken(page: Page): Promise<void> {
  const text = await page.locator('body').innerText()
  expect(text).toContain('só valem em desenvolvimento')
  expect(text).not.toContain('-token')
  expect(await page.getByRole('textbox').count()).toBe(0)
  expect(await page.getByRole('button', { name: 'Entrar', exact: true }).count()).toBe(0)
}

/** Sem os scripts e sem as dicas de pré-carga, que a cópia guardada na primeira visita traz em menor número. */
const shown = (html: string) =>
  html.replace(/<script\b.*?<\/script>/gs, '').replace(/<link rel="modulepreload"[^>]*>/g, '')

/** Cria uma conta com o `fetch` da própria página, que põe o token CSRF. */
const signUp = (page: Page, name: string) =>
  page.evaluate(async (name) => {
    const body = JSON.stringify({ name, email: `${name}@exemplo.com`, password: 'segredo123' })
    const headers = { 'content-type': 'application/json' }
    return (await fetch('/api/auth/register', { method: 'POST', headers, body })).status
  }, name)

describe.runIf(installed)('/auth em produção', () => {
  it('o servidor recusa os tokens de desenvolvimento', async () => {
    for (const { base } of [ssr, spa]) {
      const connection = new LiveConnection({
        url: `${base.replace('http', 'ws')}/api/live/ws`,
        transport: 'websocket',
      })
      try {
        for (const token of TOKENS) expect(await connection.authenticate({ token })).toBe(false)
      } finally {
        connection.destroy()
      }
    }
  }, 60_000)

  it('páginas no servidor: no lugar dos tokens, o link para entrar no site', async () => {
    const { page, html } = await open(ssr)
    expect(html).toContain('só valem em desenvolvimento')
    expect(html).not.toContain('-token')
    await offersNoToken(page)
    expect(await page.getByRole('link', { name: 'Entrar no site' }).getAttribute('href')).toBe('/entrar')

    // Quem entra no site chega autenticado à conexão; sem o papel admin, o painel continua trancado.
    const name = `Zuleica${Date.now()}`
    expect(await signUp(page, name)).toBe(201)
    await status(page, 'Autenticado').waitFor()
    await page.getByText('$authenticated: true').waitFor()
    expect(await locked(page).isVisible()).toBe(true)

    // A página vai para o cache de todos: nada de quem entrou vai no HTML, que é o de quem não entrou.
    const mine = (await (await page.reload())?.text()) ?? ''
    const anonymous = await (await fetch(`${ssr.base}/auth`, { headers: { accept: 'text/html' } })).text()
    expect(mine).not.toContain(name)
    expect(shown(mine)).toBe(shown(anonymous))
    await page.close()
  }, 60_000)

  it('SPA: no lugar dos tokens, a rota de login da API', async () => {
    const { page } = await open(spa)
    await offersNoToken(page)
    expect(await page.locator('body').innerText()).toContain('POST /api/auth/login')
    expect(await page.getByRole('link', { name: 'Entrar no site' }).count()).toBe(0)

    expect(await signUp(page, `Bia${Date.now()}`)).toBe(201)
    await status(page, 'Autenticado').waitFor()
    await page.close()
  }, 60_000)
})
