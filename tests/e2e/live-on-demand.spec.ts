import { expect, test } from '@playwright/test'

test('página sem Live não baixa o cliente nem conecta; com Live, uma conexão só entre páginas', async ({ page }) => {
  const connections: string[] = []
  const modules: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname === '/api/live/sse') connections.push(pathname)
    if (/live-(?:client|react)|LiveConnection/.test(request.url())) modules.push(request.url())
  })
  await page.goto('/sobre')
  await expect(page.locator('body > [aria-live]')).toBeAttached()
  await page.waitForTimeout(500)
  expect({ connections, modules }).toEqual({ connections: [], modules: [] })

  const goTo = (name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true }).click()
  await goTo('Compartilhado')
  await expect.poll(() => connections.length).toBe(1)
  await goTo('Sobre') // sem Live: a conexão continua
  await expect(page).toHaveURL('/sobre')
  await page.waitForTimeout(500) // mais que a espera do pool para fechar
  await goTo('Contadores')
  await expect(page.getByRole('button', { name: /^Aumentar/ }).first()).toBeEnabled()
  expect(connections).toHaveLength(1)
})
