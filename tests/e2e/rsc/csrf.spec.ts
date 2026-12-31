import { expect, test } from '@playwright/test'

// Quem guardava o `fetch` ao ser importado recebia 400 (CSRF_TOKEN_MISSING) ao gravar. 401 é a rota: sair sem ter entrado.
test('biblioteca que guarda o `fetch` ao ser importada grava com o token', async ({ page }) => {
  await page.goto('/pedidos')
  const botao = page.getByRole('button', { name: 'gravar' })
  await expect(async () => {
    await botao.click()
    await expect(botao).toHaveText('gravar 401', { timeout: 500 })
  }).toPass()
})

test('pedido de fora, sem o token, continua recusado', async ({ request }) => {
  expect((await request.post('/api/auth/logout')).status()).toBe(400)
})
