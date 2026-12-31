import { test, expect } from '@playwright/test'
import { counterCard, counterValue } from './transport/helpers'

test.describe('Counter Demo', () => {
  test('should render all three counters', async ({ page }) => {
    await page.goto('/counter')

    // Os 3 cards são ilhas Live que só montam após hidratar/conectar.
    await expect(page.getByText('Conectado').first()).toBeVisible({ timeout: 25_000 })

    // 3 counter sections (headings — evita casar a descrição "...shared room.")
    await expect(page.getByRole('heading', { name: 'Estado local' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Sala isolada' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Sala compartilhada' })).toBeVisible()
  })

  test('should increment local counter', async ({ page }) => {
    await page.goto('/counter')

    // Espera o Live conectar (badge "Connected") para as actions funcionarem
    const card = counterCard(page, 'Estado local')
    await expect(card.getByText('Conectado')).toBeVisible({ timeout: 25_000 })
    const before = await counterValue(card)

    // Botões usam aria-label ("Aumentar Estado local" / "Diminuir ...")
    await card.getByRole('button', { name: 'Aumentar Estado local' }).click()
    await expect.poll(() => counterValue(card)).toBe(before + 1)

    await card.getByRole('button', { name: 'Diminuir Estado local' }).click()
    await expect.poll(() => counterValue(card)).toBe(before)

    await expect(page.getByRole('heading', { name: 'Estado local' })).toBeVisible()
  })

  test('should show Live connection status', async ({ page }) => {
    await page.goto('/counter')

    // Os 3 cards conectam (transporte padrão: SSE)
    await expect(page.getByText('Conectado')).toHaveCount(3, { timeout: 25_000 })
  })
})
