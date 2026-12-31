import { test, expect, type Page } from '@playwright/test'

/** Com páginas no servidor o botão aparece antes de o JavaScript chegar: um clique cedo demais não faz nada. */
async function clickAndSee(page: Page, button: string, text: string) {
  await expect(async () => {
    await page.getByText(button).click()
    await expect(page.locator('pre code')).toContainText(text, { timeout: 1000 })
  }).toPass({ timeout: 20_000 })
}

// A mesma tela nos dois modos: rota de App.tsx na SPA, pages/api-test.tsx com páginas no servidor.
test.describe('API Test Page', () => {
  test('should render API test page', async ({ page }) => {
    await page.goto('/api-test')

    await expect(page.getByRole('heading', { name: 'Teste da API com Eden Treaty' })).toBeVisible()
    await expect(page.getByText('O servidor está no ar?')).toBeVisible()
    await expect(page.getByText('Listar usuários')).toBeVisible()
    await expect(page.getByText('Criar usuário')).toBeVisible()
  })

  test('should call health check API', async ({ page }) => {
    await page.goto('/api-test')
    await clickAndSee(page, 'O servidor está no ar?', 'status')
  })

  test('should create user via API', async ({ page }) => {
    await page.goto('/api-test')
    await clickAndSee(page, 'Criar usuário', 'success')
  })
})

test('a lista de usuários pede login', async ({ request }) => {
  expect((await request.get('/api/users')).status()).toBe(401)
})
