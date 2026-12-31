import { test, expect } from '@playwright/test'

test.describe('Homepage', () => {
  test('should render homepage with FluxStack title', async ({ page }) => {
    await page.goto('/')

    await expect(page.getByRole('heading', { name: /FluxStack/ })).toBeVisible()

    // 3 feature cards (headings, p/ evitar match com o parágrafo descritivo)
    await expect(page.getByRole('heading', { name: 'Runtime rápido' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Tipos de ponta a ponta' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Live Components' })).toBeVisible()
  })

  // O badge "API Online" (health check no client) só existe na HomePage do SPA
  // legado. No RSC a home é server component, sem fetch no client.
  test('should show API status as online (SPA legado)', async ({ page }) => {
    test.skip(process.env.RSC_ENABLED !== 'false', 'só no modo SPA (RSC_ENABLED=false)')
    await page.goto('/')
    await expect(page.getByText('API no ar')).toBeVisible({ timeout: 15_000 })
  })

  test('should render as server component and navigate to a Live page (RSC)', async ({ page }) => {
    test.skip(process.env.RSC_ENABLED === 'false', 'só no modo RSC')
    await page.goto('/')
    await expect(page.getByText('Renderizado no servidor (RSC)')).toBeVisible()

    // Navegação pela navbar (file-based routing) chega numa página Live que conecta.
    await page.getByRole('navigation').getByRole('link', { name: 'Contadores' }).click()
    await expect(page).toHaveURL(/\/counter$/)
    await expect(page.getByText('Conectado').first()).toBeVisible({ timeout: 30_000 })
  })
})
