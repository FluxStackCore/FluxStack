import { test, expect } from '@playwright/test'

test.describe('Form Demo', () => {
  test('should render form with all fields', async ({ page }) => {
    await page.goto('/form')

    await expect(page.getByRole('heading', { name: 'Formulário de contato' })).toBeVisible({ timeout: 25_000 })

    // Campos visíveis (placeholders reais do redesign)
    await expect(page.getByPlaceholder('Ada Lovelace')).toBeVisible()
    await expect(page.getByPlaceholder('ada@exemplo.com')).toBeVisible()
    await expect(page.getByPlaceholder('Conte o que você quer construir...')).toBeVisible()
  })

  test('should show connection status indicator', async ({ page }) => {
    await page.goto('/form')

    // Badge de conexão (Connected / Offline) — qualquer um dos dois.
    const connected = page.getByText('Conectado')
    const offline = page.getByText('Sem conexão')
    await expect(connected.or(offline).first()).toBeVisible({ timeout: 25_000 })
  })

  test('should fill form fields', async ({ page }) => {
    await page.goto('/form')
    await expect(page.getByPlaceholder('Ada Lovelace')).toBeVisible({ timeout: 25_000 })

    await page.getByPlaceholder('Ada Lovelace').fill('Test User')
    await expect(page.getByPlaceholder('Ada Lovelace')).toHaveValue('Test User')

    await page.getByPlaceholder('ada@exemplo.com').fill('test@example.com')
    await expect(page.getByPlaceholder('ada@exemplo.com')).toHaveValue('test@example.com')

    await page.getByPlaceholder('Conte o que você quer construir...').fill('Hello e2e')
    await expect(page.getByPlaceholder('Conte o que você quer construir...')).toHaveValue('Hello e2e')
  })
})
