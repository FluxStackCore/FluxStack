import { test, expect } from '@playwright/test'

test.describe('Ping Pong', () => {
  test('should render ping pong interface', async ({ page }) => {
    await page.goto('/ping-pong')

    await expect(page.getByRole('heading', { name: 'Medidor de latência' })).toBeVisible({ timeout: 25_000 })

    // Botão de ping + métricas (redesign)
    await expect(page.getByRole('button', { name: 'Ping' })).toBeVisible()
    await expect(page.getByText('Online')).toBeVisible()
    await expect(page.getByText('Total de pings')).toBeVisible()
  })

  test('should show connection status', async ({ page }) => {
    await page.goto('/ping-pong')

    // Espera o WS conectar (badge Connected)
    await expect(page.getByText('Conectado').first()).toBeVisible({ timeout: 25_000 })
  })
})
