import { expect, test, type Page } from '@playwright/test'

// Telas de conta: /entrar/esqueci, as que os links do e-mail abrem e /conta. O caminho com o link, que aqui só sai no
// terminal do servidor, está em tests/unit/app/auth/account-screens.test.ts.
const unique = () => crypto.randomUUID().slice(0, 13)

async function signUp(page: Page): Promise<string> {
  const email = `${unique()}@exemplo.com`
  await page.goto('/entrar')
  const account = page.getByRole('form', { name: 'Criar conta' })
  await account.getByLabel('Nome').fill('Ana')
  await account.getByLabel('E-mail').fill(email)
  await account.getByLabel('Senha').fill('segredo123')
  await account.getByRole('button').click()
  await expect(page).toHaveURL('/blog')
  return email
}

async function signIn(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/entrar')
  const form = page.getByRole('form', { name: 'Entrar' })
  await form.getByLabel('E-mail').fill(email)
  await form.getByLabel('Senha').fill(password)
  await form.getByRole('button').click()
  await expect(page).toHaveURL('/blog')
}

async function changePassword(page: Page, current: string, password: string): Promise<void> {
  const form = page.getByRole('form', { name: 'Trocar a senha' })
  await form.getByLabel('Senha atual').fill(current)
  await form.getByLabel('Senha nova', { exact: true }).fill(password)
  await form.getByLabel('Repita a senha nova').fill(password)
  await form.getByRole('button').click()
}

for (const javaScriptEnabled of [true, false]) {
  test.describe(javaScriptEnabled ? 'com JavaScript' : 'sem JavaScript', () => {
    test.use({ javaScriptEnabled })

    test('de "Entrar" ao pedido do link: a tela não diz se a conta existe', async ({ page }) => {
      await page.goto('/entrar')
      await page.getByRole('link', { name: 'Esqueci a senha' }).click()
      await expect(page).toHaveURL('/entrar/esqueci')
      const email = `${unique()}@exemplo.com`
      await page.getByLabel('E-mail').fill(email)
      await page.getByRole('button', { name: 'Enviar link' }).click()
      await expect(page.getByRole('status')).toContainText(`Se houver uma conta com ${email}`)
    })

    test('link que não vale mais: diz isso e leva a pedir outro', async ({ page }) => {
      for (const [path, next] of [
        ['/entrar/nova-senha?token=velho', '/entrar/esqueci'],
        ['/entrar/confirmar-email', '/entrar'],
      ] as const) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1, name: 'Este link não vale mais' })).toBeVisible()
        await page.getByRole('link', { name: 'Pedir outro link' }).click()
        await expect(page).toHaveURL(next)
      }
    })

    test('/conta: só de quem entrou, e trocar o e-mail pede a senha', async ({ page }) => {
      await page.goto('/conta')
      await expect(page).toHaveURL('/entrar')
      const email = await signUp(page)
      await page.goto('/conta')
      await expect(page.getByText(`${email} (não confirmado)`)).toBeVisible()
      const change = page.getByRole('form', { name: 'Trocar o e-mail' })
      const send = async (password: string) => {
        await change.getByLabel('E-mail novo').fill(`nova-${email}`)
        await change.getByLabel('Senha atual').fill(password)
        await change.getByRole('button').click()
      }
      await send('errada123')
      await expect(change.getByRole('alert')).toHaveText('Senha incorreta.')
      await send('segredo123')
      await expect(change.getByRole('status')).toContainText(`nova-${email}`)
      await page.reload()
      await expect(page.getByText(`${email} (não confirmado)`)).toBeVisible()
    })

    test('trocar a senha: quem trocou continua, e o outro aparelho sai', async ({ page, browser, baseURL }) => {
      const email = await signUp(page)
      const phone = await browser.newPage({ baseURL: baseURL!, javaScriptEnabled })
      await signIn(phone, email, 'segredo123')

      await page.goto('/conta')
      const form = page.getByRole('form', { name: 'Trocar a senha' })
      await changePassword(page, 'errada123', 'nova-senha')
      await expect(form.getByRole('alert')).toHaveText('Senha incorreta.')
      await changePassword(page, 'segredo123', 'nova-senha')
      await expect(form.getByRole('status')).toContainText('Senha trocada')
      await page.goto('/conta')
      await expect(page).toHaveURL('/conta')
      await phone.goto('/conta')
      await expect(phone).toHaveURL('/entrar')
      await signIn(phone, email, 'nova-senha')
      await phone.close()
    })
  })
}

test('desfazer a troca de e-mail: link que não vale mais', async ({ page }) => {
  await page.goto('/entrar/desfazer-email?token=velho')
  await expect(page.getByRole('heading', { level: 1, name: 'Este link não vale mais' })).toBeVisible()
  await page.getByRole('link', { name: 'Esqueci a senha' }).click()
  await expect(page).toHaveURL('/entrar/esqueci')
})

test('trocar a senha com telas Live abertas: a de quem trocou continua logada, e a do outro aparelho sai', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const status = (tab: Page, text: string) =>
    expect(tab.getByText(text, { exact: true }).first()).toBeVisible({ timeout: 30_000 })
  const email = await signUp(page)
  const live = await context.newPage()
  const phone = await browser.newPage({ baseURL: baseURL! })
  await signIn(phone, email, 'segredo123')
  for (const tab of [live, phone]) {
    await tab.goto('/auth')
    await status(tab, 'Authenticated')
  }

  await page.goto('/conta')
  await changePassword(page, 'segredo123', 'nova-senha')
  await expect(page.getByRole('status').filter({ hasText: 'Senha trocada' })).toBeVisible()
  await status(phone, 'Anonymous')
  await status(live, 'Authenticated')
  await expect(live.getByRole('link', { name: 'Olá, Ana' })).toBeVisible()
  await phone.close()
})
