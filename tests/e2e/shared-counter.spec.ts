import { test, expect } from '@playwright/test'
import { sharedValue } from './transport/helpers'

test.describe('Shared Counter', () => {
  test('should render shared counter with room info', async ({ page }) => {
    await page.goto('/shared-counter')

    await expect(page.getByRole('heading', { name: 'Contador Compartilhado' })).toBeVisible()

    // Espera a conexão Live (pode levar um instante com testes em paralelo)
    await expect(page.getByText('Conectado')).toBeVisible({ timeout: 25_000 })
  })

  test('should increment shared counter', async ({ page }) => {
    await page.goto('/shared-counter')

    // Espera a conexão Live
    await expect(page.getByText('Conectado')).toBeVisible({ timeout: 25_000 })
    const before = await sharedValue(page)

    // Click + button: o valor sobe (contador global; outro teste pode mexer ao
    // mesmo tempo, então basta mudar para cima).
    await page.getByRole('button', { name: 'Aumentar' }).click()
    await expect.poll(() => sharedValue(page)).toBeGreaterThan(before)

    // Verify the page is still functional (no crash, no error)
    await expect(page.getByRole('heading', { name: 'Contador Compartilhado' })).toBeVisible()

    // The "Reset" button should still be visible (component didn't crash)
    await expect(page.getByRole('button', { name: 'Reset' })).toBeVisible()
  })
})
