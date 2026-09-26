import { test, expect } from './fixtures'

// /api-test é uma rota do React Router legado (App.tsx). No modo padrão (RSC,
// file-based em app/client/src/pages) ela não existe: pages/ApiTestPage.tsx é
// PascalCase, ou seja, componente auxiliar e não rota (ver framework/routes.ts).
const RSC = process.env.RSC_ENABLED !== 'false'

test.describe('API Test Page (SPA legado, RSC_ENABLED=false)', () => {
  test.skip(RSC, 'rota só existe no modo SPA (React Router)')

  test('should render API test page', async ({ page }) => {
    await page.goto('/api-test')

    await expect(page.getByRole('heading', { name: 'Eden Treaty API Test' })).toBeVisible()
    await expect(page.getByText('Health Check')).toBeVisible()
    await expect(page.getByText('List Users')).toBeVisible()
    await expect(page.getByText('Create User')).toBeVisible()
  })

  test('should call health check API', async ({ page }) => {
    await page.goto('/api-test')
    await expect(page.getByText('Health Check')).toBeVisible({ timeout: 10_000 })
    await page.getByText('Health Check').click()
    await expect(page.locator('pre code')).toContainText('status', { timeout: 10_000 })
  })

  test('should create user via API', async ({ page }) => {
    await page.goto('/api-test')
    await expect(page.getByText('Create User')).toBeVisible({ timeout: 10_000 })
    await page.getByText('Create User').click()
    await expect(page.locator('pre code')).toContainText('success', { timeout: 10_000 })
  })
})

test.describe('API Test Page (modo RSC)', () => {
  test.skip(!RSC, 'só no modo RSC')

  test('/api-test não é rota no RSC → 404', async ({ page }) => {
    const res = await page.goto('/api-test')
    expect(res?.status()).toBe(404)
  })

  test('a API que a página testava responde (health + listar usuários)', async ({ request }) => {
    const health = await request.get('/api/health')
    expect(health.ok()).toBe(true)
    expect(await health.json()).toHaveProperty('status')

    const users = await request.get('/api/users')
    expect(users.ok()).toBe(true)
    expect((await users.json()).success).toBe(true)
  })
})
