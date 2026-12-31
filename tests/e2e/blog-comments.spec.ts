import type { Page } from '@playwright/test'
import { test, expect } from '@playwright/test'

// Exemplo de Server Actions: conta em /entrar e comentários em /blog/<post>.
const POST = '/blog/hello-world'
const unique = () => crypto.randomUUID().slice(0, 13)

async function signUp(page: Page, name: string) {
  await page.goto('/entrar')
  const form = page.getByRole('form', { name: 'Criar conta' })
  await form.getByLabel('Nome').fill(name)
  await form.getByLabel('E-mail').fill(`${unique()}@exemplo.com`)
  await form.getByLabel('Senha').fill('segredo123')
  await form.getByRole('button').click()
  await expect(page).toHaveURL('/blog')
}

async function comment(page: Page, text: string) {
  await page.getByLabel('Comentário', { exact: true }).fill(text)
  await page.getByRole('button', { name: 'Comentar' }).click()
}

const comments = (page: Page) => page.getByRole('region', { name: 'Comentários' }).getByRole('listitem')

for (const javaScriptEnabled of [true, false]) {
  test.describe(javaScriptEnabled ? 'com JavaScript' : 'sem JavaScript', () => {
    test.use({ javaScriptEnabled })

    test('comentar exige login; depois aparece para todos', async ({ page, browser, baseURL }) => {
      const text = `olá ${unique()}`
      await page.goto(POST)
      await comment(page, text)
      await expect(page.getByRole('alert')).toContainText('Entre na sua conta')
      await expect(page.getByLabel('Comentário', { exact: true })).toHaveValue(text)
      await expect(comments(page).filter({ hasText: text })).toHaveCount(0)

      await signUp(page, 'Ana <b>')
      await page.goto(POST)
      await comment(page, text)
      await expect(comments(page).filter({ hasText: text })).toHaveText(`Ana <b>: ${text}`)
      await expect(page.getByLabel('Comentário', { exact: true })).toHaveValue('')

      // Outra pessoa, sem conta, já vê na primeira visita.
      const visitor = await browser.newPage({ baseURL: baseURL! })
      await visitor.goto(POST)
      await expect(comments(visitor).filter({ hasText: text })).toHaveCount(1)
      await visitor.close()
    })

    test('entrar com senha errada, com a certa e sair', async ({ page, request }) => {
      const account = { name: 'Bia', email: `${unique()}@exemplo.com`, password: 'segredo123' }
      await request.get('/')
      const token = (await request.storageState()).cookies.find(({ name }) => name === 'XSRF-TOKEN')!.value
      expect(
        (await request.post('/api/auth/register', { data: account, headers: { 'X-CSRF-Token': token } })).status(),
      ).toBe(201)

      const me = async () => (await page.request.get('/api/auth/me')).status()
      const signIn = async (password: string) => {
        const form = page.getByRole('form', { name: 'Entrar' })
        await form.getByLabel('E-mail').fill(account.email)
        await form.getByLabel('Senha').fill(password)
        await form.getByRole('button').click()
      }
      await page.goto('/entrar')
      await signIn('errada123')
      await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.')
      expect(await me()).toBe(401)
      await signIn(account.password)
      await expect(page).toHaveURL('/blog')
      expect(await me()).toBe(200)
      await page.goto('/entrar')
      await page.getByRole('button', { name: 'Sair da conta' }).click()
      await expect(page).toHaveURL('/')
      expect(await me()).toBe(401)
    })
  })
}

test('o menu mostra quem entrou, e o HTML não', async ({ page, request }) => {
  await signUp(page, 'Bia')
  await expect(page.getByRole('link', { name: 'Olá, Bia' })).toBeVisible()
  await page.reload()
  await page.getByRole('link', { name: 'Olá, Bia' }).click()
  await expect(page.getByText('Você entrou como Bia.')).toBeVisible()
  expect(await (await request.get('/entrar')).text()).not.toContain('Bia')

  await page.getByRole('button', { name: 'Sair da conta' }).click()
  await expect(page.getByRole('link', { name: 'Entrar', exact: true })).toBeVisible()
})
