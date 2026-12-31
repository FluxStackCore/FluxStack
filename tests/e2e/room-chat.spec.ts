import { test, expect } from '@playwright/test'

test.describe('Room Chat', () => {
  test('should render room chat interface', async ({ page }) => {
    await page.goto('/room-chat')

    // Sidebar de salas
    await expect(page.getByRole('heading', { name: 'Salas', exact: true })).toBeVisible({ timeout: 25_000 })

    // Salas padrão
    await expect(page.getByText('Geral').first()).toBeVisible()
    await expect(page.getByText('Engenharia')).toBeVisible()
    await expect(page.getByText('Suporte')).toBeVisible()
  })

  test('should click on a room', async ({ page }) => {
    await page.goto('/room-chat')
    await expect(page.getByText('Geral').first()).toBeVisible({ timeout: 25_000 })

    // Clica numa sala — não deve quebrar
    await page.getByText('Engenharia').first().click()
    await page.waitForTimeout(1_500)
    await expect(page.getByText('Engenharia').first()).toBeVisible()
  })
})

test('duas pessoas veem quem está na sala e quem está digitando', async ({ page, browser }) => {
  const join = async (tab: typeof page) => {
    await tab.goto('/room-chat')
    await tab.getByRole('button', { name: 'Suporte' }).click({ timeout: 25_000 })
    await expect(tab.getByLabel('Mensagem', { exact: true })).toBeVisible()
  }
  const people = (tab: typeof page) => tab.getByRole('list', { name: 'Pessoas nesta sala' }).getByRole('listitem')
  await join(page)
  await expect(people(page)).toHaveCount(1)
  await expect(people(page)).toContainText('(você)')

  const visitor = await browser.newContext()
  const other = await visitor.newPage()
  await join(other)
  await expect(people(page)).toHaveCount(2)
  await expect(page.getByText('2 online')).toBeVisible()

  await other.getByLabel('Mensagem', { exact: true }).pressSequentially('oi')
  await expect(page.getByTestId('typing')).toContainText('está digitando…')
  await expect(other.getByTestId('typing')).toBeEmpty()
  await expect(page.getByTestId('typing')).toBeEmpty({ timeout: 8_000 })

  await other.getByRole('button', { name: 'Sair', exact: true }).click()
  await expect(people(page)).toHaveCount(1)
  await visitor.close()
})
