import { expect, test } from '@playwright/test'

// Telas de conta: /entrar/esqueci, as que os links do e-mail abrem e /conta. O caminho com o link, que aqui só sai no
// terminal do servidor, está em tests/unit/app/auth/account-screens.test.ts.
const unique = () => crypto.randomUUID().slice(0, 13)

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
      const email = `${unique()}@exemplo.com`
      const account = page.getByRole('form', { name: 'Criar conta' })
      await account.getByLabel('Nome').fill('Ana')
      await account.getByLabel('E-mail').fill(email)
      await account.getByLabel('Senha').fill('segredo123')
      await account.getByRole('button').click()
      await expect(page).toHaveURL('/blog')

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
  })
}
