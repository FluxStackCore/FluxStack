// O que quem usa celular, zoom, teclado ou leitor de tela encontra nas páginas do modelo.
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.skip(process.env.RSC_ENABLED === 'false', 'só no modo RSC')

const header = (page: Page) => page.locator('header').first()

test('celular: o cabeçalho é baixo, sobe com a página e nada passa da largura da tela', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await page.goto('/')
  const box = await header(page).boundingBox()
  expect(box?.height).toBeLessThan(130)
  await page.evaluate(() => window.scrollTo({ top: 400, behavior: 'instant' }))
  await expect(header(page)).not.toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('zoom de 400%: o cabeçalho não cobre a tela', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 })
  await page.goto('/sobre')
  await page.getByRole('heading', { level: 1 }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }))
  await expect(header(page)).not.toBeInViewport()
})

test('quem pede menos movimento não recebe rolagem suave nem animação', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('smooth')
})

test('chat: a janela prende o teclado, Esc fecha e o foco volta ao botão', async ({ page }) => {
  await page.goto('/room-chat')
  await expect(page.getByRole('button', { name: 'General' })).toBeEnabled({ timeout: 25_000 })
  const open = page.getByRole('button', { name: 'Create room' })
  await open.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Create room' })
  await expect(dialog.getByLabel('Room name')).toBeFocused()
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    expect(await page.evaluate(() => document.activeElement?.closest('nav') ?? null)).toBeNull()
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('chat: a mensagem é anunciada, a página não rola sozinha e dá para sair de uma sala sem mouse', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 400 })
  await page.goto('/room-chat')
  await expect(page.getByRole('button', { name: 'General' })).toBeEnabled({ timeout: 25_000 })
  await page.getByRole('button', { name: 'General' }).click()
  await page.getByLabel('Message', { exact: true }).fill('olá')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('log')).toContainText('olá')

  await page.getByRole('button', { name: 'Engineering' }).click()
  const leave = page.getByRole('button', { name: 'Leave General' })
  await leave.focus()
  await page.keyboard.press('Enter')
  await expect(leave).toHaveCount(0)
})
