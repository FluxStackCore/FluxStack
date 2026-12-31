// O botão "voltar" num Chrome de verdade, contra o servidor de produção: quem saiu da conta não revê o que era
// dele, e a primeira visita a uma página pública volta na hora, pelo cache de voltar e avançar do navegador.
import { existsSync } from 'fs'
import { chromium, type Browser, type Page } from '@playwright/test'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startProductionServer, type ProductionServer } from '../../fixtures/production-server'

// Sem o Chromium do Playwright (`bunx playwright install chromium`) não há como testar.
const installed = existsSync(chromium.executablePath())
if (!installed) console.warn('[back-button] Chromium do Playwright não instalado: testes pulados')

let server: ProductionServer
let browser: Browser

beforeAll(async () => {
  if (!installed) return
  server = await startProductionServer()
  // O Playwright desliga o cache de voltar e avançar, e o Chromium reduzido (headless shell) não o tem:
  // aqui ele é o que está em teste, então vai o Chromium completo, com o cache ligado.
  browser = await chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] })
}, 240_000)
afterAll(async () => {
  await browser?.close()
  await server?.stop()
})

type Marked = Window & { kept?: boolean }
/** Marca a página viva; depois de voltar, a marca só existe se ela veio do cache de voltar e avançar. */
const mark = (page: Page) =>
  page.evaluate(() => {
    ;(window as Marked).kept = true
  })
const kept = (page: Page) => page.evaluate(() => (window as Marked).kept === true)
/** Volta uma página. Vinda do cache do navegador ela não dispara `load`; a espera cobre o que chegaria depois. */
async function back(page: Page) {
  await page.goBack({ waitUntil: 'commit' })
  await page.waitForTimeout(500)
}
const control = async (page: Page, path: string) => (await page.goto(path))?.headers()['cache-control']

describe.skipIf(!installed)('voltar no navegador', () => {
  it('depois de sair da conta, voltar não mostra dado da pessoa', async () => {
    const context = await browser.newContext({ baseURL: server.base })
    const page = await context.newPage()
    const name = `Zuleica${Date.now()}`
    const visible = async () => ((await page.locator('body').innerText()).includes(name) ? 'com o nome' : 'sem o nome')

    await page.goto('/') // primeira visita: ganha o cookie CSRF
    const { token } = (await (await context.request.get('/api/__csrf')).json()) as { token: string }
    const register = await context.request.post('/api/auth/register', {
      data: { name, email: `${name}@exemplo.com`, password: 'segredo123' },
      headers: { 'x-csrf-token': token, origin: server.base },
    })
    expect(register.status()).toBe(201)

    // Com a conta: a página por pessoa traz o nome e nunca pode ser guardada.
    expect(await control(page, '/pessoal')).toBe('private, no-store')
    await expect.poll(() => page.getByTestId('devagar').textContent()).toBe(name)
    // As públicas não o trazem do servidor; quem o mostra no cabeçalho é o navegador, depois.
    for (const path of ['/', '/vazamento/compartilhada', '/longa']) {
      expect(await control(page, path)).toMatch(/^public|^private, no-store$/)
      expect(await (await context.request.get(path)).text()).not.toContain(name)
      await expect.poll(visible).toBe('com o nome')
    }
    await page.goto('/pessoal')
    await expect.poll(() => page.getByTestId('nome').textContent()).toBe(name)

    await page.getByRole('button', { name: 'Sair' }).click()
    await expect.poll(() => page.getByTestId('nome').textContent()).toBe('ninguém')
    await page.goto('/longa')
    await expect.poll(visible).toBe('sem o nome')

    // Volta por tudo o que foi aberto, inclusive as duas visitas a /pessoal.
    const seen: string[] = []
    for (let step = 0; step < 6; step++) {
      await back(page)
      seen.push(`${new URL(page.url()).pathname} ${await visible()}`)
    }
    expect(seen).toEqual([
      '/pessoal sem o nome',
      '/longa sem o nome',
      '/vazamento/compartilhada sem o nome',
      '/ sem o nome',
      '/pessoal sem o nome',
      '/ sem o nome',
    ])
    await context.close()
  }, 60_000)

  it('a primeira visita a uma página pública volta pelo cache do navegador', async () => {
    const context = await browser.newContext({ baseURL: server.base })
    const page = await context.newPage()
    await page.goto('/longa') // deixa a cópia guardada no servidor, e este visitante com o cookie
    await context.clearCookies()

    // Primeira visita: sem o cookie CSRF, a página chega com ele.
    const first = await page.goto('/')
    expect(await first?.headerValue('set-cookie')).toContain('XSRF-TOKEN=')
    expect(first?.headers()['cache-control']).toBe('private, no-cache')
    await mark(page)
    await page.goto('/longa')
    await back(page)
    expect(await kept(page), 'a primeira visita deveria voltar do cache').toBe(true)

    // Controle: da segunda visita em diante (`public`) já voltava.
    await mark(page)
    await page.goto('/longa')
    await back(page)
    expect(await kept(page)).toBe(true)
    await context.close()
  }, 60_000)
})
