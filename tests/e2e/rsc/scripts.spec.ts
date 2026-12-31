// <Script>: roda na primeira visita e ao chegar por um link, uma vez só, e avisa.
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

/** Cada arquivo anota que rodou; `falha.js` não responde. */
async function serve(page: Page) {
  const asked: string[] = []
  await page.route('**/fora/*.js', async (route) => {
    const name = new URL(route.request().url()).pathname.slice('/fora/'.length, -'.js'.length)
    asked.push(name)
    if (name === 'falha') return route.abort()
    const body = `window.visto = [...(window.visto ?? []), '${name}']`
    await route.fulfill({ contentType: 'text/javascript', body, headers: { 'access-control-allow-origin': '*' } })
  })
  return asked
}
const ran = (page: Page) => page.evaluate(() => (window as { visto?: string[] }).visto?.toSorted() ?? [])
const events = (page: Page) => page.getByTestId('eventos')
const all = ['codigo', 'comum', 'direto', 'preguica', 'widget']

for (const how of ['na primeira visita', 'chegando pelo link']) {
  test(`${how}, todos rodam uma vez, e o widget é avisado`, async ({ page }) => {
    const asked = await serve(page)
    const link = page.getByRole('link', { name: 'ir /scripts', exact: true })
    if (how === 'na primeira visita') await page.goto('/scripts')
    else {
      await page.goto('/longa')
      await page.locator('body > [aria-live]').waitFor({ state: 'attached' })
      await link.click()
    }
    await expect.poll(() => ran(page)).toEqual(all)
    await expect(events(page)).toHaveText(/^(?=.*carregou, pronto, pronto 2)(?=.*falhou)(?!.*nunca)/)
    const tag = page.locator('script[src="/fora/direto.js"]')
    await expect(tag).toHaveAttribute('data-conta', '42')
    await expect(tag).toHaveAttribute('crossorigin', 'anonymous')

    // Saiu e voltou: nada roda nem é pedido de novo, a não ser o que falhou; e a tela é avisada outra vez.
    await page.getByRole('link', { name: 'ir /longa', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Longa' })).toBeVisible()
    await link.click()
    await expect(events(page)).toHaveText(/^(?=.*pronto, pronto 2)(?=.*falhou)(?!.*carregou)/)
    expect(await ran(page)).toEqual(all)
    expect(asked.toSorted()).toEqual(['comum', 'direto', 'falha', 'falha', 'preguica', 'widget'])
  })
}
