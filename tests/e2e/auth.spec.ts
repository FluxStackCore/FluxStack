import { test, expect, type Page } from '@playwright/test'

// O servidor destes testes é o de desenvolvimento, que aceita os tokens do DevAuthProvider. A tela de produção, que
// não os oferece, está em tests/integration/live/auth-demo-production.test.ts.

const status = (page: Page) => page.getByRole('status')
const locked = (page: Page) => page.getByRole('heading', { name: 'Painel de admin trancado' })
const panel = (page: Page) => page.getByRole('heading', { name: 'Painel de admin', exact: true })

async function open(page: Page) {
  await page.goto('/auth')
  // Só aparece depois de o servidor recusar a montagem: a conexão já está aberta, e anônima.
  await expect(locked(page)).toBeVisible({ timeout: 25_000 })
  await expect(status(page)).toHaveText('Anônimo')
}

async function enter(page: Page, token: string) {
  await page.getByLabel('Token').fill(token)
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
}

test.describe('Demonstração de permissões', () => {
  test('admin-token entra: o painel protegido monta, e a ação que pede permissão roda', async ({ page }) => {
    await open(page)
    await enter(page, 'admin-token')

    await expect(status(page)).toHaveText('Autenticado')
    await expect(panel(page)).toBeVisible()
    // A lista é estado do componente: só chega depois de o servidor aceitar a montagem.
    await expect(page.getByText('Alice')).toBeVisible()
    await page.getByRole('button', { name: 'Apagar Bob' }).click()
    await expect(page.getByRole('button', { name: 'Apagar Bob' })).toHaveCount(0)
    await expect(page.getByText('DELETE_USER')).toBeVisible()

    await page.getByRole('button', { name: 'Sair', exact: true }).click()
    await expect(status(page)).toHaveText('Anônimo')
    await expect(locked(page)).toBeVisible()
    await expect(page.getByText('Alice')).toHaveCount(0)
  })

  test('user-token entra, e sem o papel admin o painel continua trancado', async ({ page }) => {
    await open(page)
    await enter(page, 'user-token')

    await expect(status(page)).toHaveText('Autenticado')
    await expect(page.getByText('$authenticated: true')).toBeVisible()
    await expect(locked(page)).toBeVisible()
    await expect(panel(page)).toHaveCount(0)
  })

  test('token recusado mostra o motivo', async ({ page }) => {
    await open(page)
    await enter(page, 'token-que-nao-existe')

    await expect(page.getByRole('alert')).toContainText('Token recusado')
    await expect(status(page)).toHaveText('Anônimo')
    await expect(locked(page)).toBeVisible()

    await enter(page, 'admin-token')
    await expect(panel(page)).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})
