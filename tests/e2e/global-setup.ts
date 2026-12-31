import { chromium, type FullConfig } from '@playwright/test'

/**
 * Aquecimento: o `webServer.url` só garante o SSR respondendo. Os módulos do
 * cliente (Vite dev, RSC) compilam no primeiro acesso de um navegador e, com
 * 4 servidores e vários workers a frio no Windows, isso passava de 20-30s e
 * estourava os timeouts dos primeiros testes. Aqui cada servidor recebe uma
 * visita às páginas Live antes da suíte começar.
 */
const PAGES = ['/counter', '/shared-counter', '/form', '/auth', '/ping-pong', '/room-chat']

export default async function globalSetup(config: FullConfig) {
  const baseURLs = [...new Set(config.projects.map((p) => p.use.baseURL).filter(Boolean))] as string[]
  const browser = await chromium.launch()
  try {
    await Promise.all(
      baseURLs.map(async (baseURL) => {
        const context = await browser.newContext({ baseURL })
        const page = await context.newPage()
        const fixtures = (await context.request.get('/lento')).ok() // servidor `rsc`: outras páginas
        const written = (await context.request.get('/counter')).status() === 404 // servidor `dev`: só a página inicial
        const paths = fixtures ? ['/', '/artigos/a', '/artigos/erro', '/tardio/ok'] : written ? ['/'] : PAGES
        for (const path of paths) {
          await page.goto(path)
          // Criados com a página já hidratada: pela conexão Live ou, sem Live, pelo entry.browser.
          await page
            .locator(fixtures || written ? 'body > [aria-live]' : '[data-live-keepalive]')
            .waitFor({ state: 'attached', timeout: 120_000 })
            .catch(() => {
              /* aquecimento é best-effort; o teste acusa se falhar */
            })
        }
        await context.close()
      }),
    )
  } finally {
    await browser.close()
  }
}
