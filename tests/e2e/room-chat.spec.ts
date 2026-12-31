import { test, expect } from '@playwright/test'

test.describe('Room Chat', () => {
  test('should render room chat interface', async ({ page }) => {
    await page.goto('/room-chat')

    // Sidebar de salas
    await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible({ timeout: 25_000 })

    // Salas padrão (redesign: nomes em inglês)
    await expect(page.getByText('General').first()).toBeVisible()
    await expect(page.getByText('Engineering')).toBeVisible()
    await expect(page.getByText('Support')).toBeVisible()
  })

  test('should click on a room', async ({ page }) => {
    await page.goto('/room-chat')
    await expect(page.getByText('General').first()).toBeVisible({ timeout: 25_000 })

    // Clica numa sala — não deve quebrar
    await page.getByText('Engineering').first().click()
    await page.waitForTimeout(1_500)
    await expect(page.getByText('Engineering').first()).toBeVisible()
  })
})

test('duas pessoas veem quem está na sala e quem está digitando', async ({ page, browser }) => {
  const join = async (tab: typeof page) => {
    await tab.goto('/room-chat')
    await tab.getByRole('button', { name: 'Support' }).click({ timeout: 25_000 })
    await expect(tab.getByLabel('Message', { exact: true })).toBeVisible()
  }
  const people = (tab: typeof page) => tab.getByRole('list', { name: 'People in this room' }).getByRole('listitem')
  await join(page)
  await expect(people(page)).toHaveCount(1)
  await expect(people(page)).toContainText('(you)')

  const visitor = await browser.newContext()
  const other = await visitor.newPage()
  await join(other)
  await expect(people(page)).toHaveCount(2)
  await expect(page.getByText('2 online')).toBeVisible()

  await other.getByLabel('Message', { exact: true }).pressSequentially('oi')
  await expect(page.getByTestId('typing')).toContainText('is typing…')
  await expect(other.getByTestId('typing')).toBeEmpty()
  await expect(page.getByTestId('typing')).toBeEmpty({ timeout: 8_000 })

  await other.getByRole('button', { name: 'Leave', exact: true }).click()
  await expect(people(page)).toHaveCount(1)
  await visitor.close()
})
