// As telas de conta do modelo (#123): o que as ações de /entrar e /conta respondem.
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import './setup'
import { askConfirmation, changeEmail } from '@client/src/pages/conta/actions'
import { askPasswordReset, confirmEmail, saveNewPassword, signIn, signUp } from '@client/src/pages/entrar/actions'
import { appConfig } from '@config/system/app.config'
import { authConfig } from '@config/system/auth.config'
import { jobs } from '@core/server/jobs'
import { serverLog } from '@core/utils/server-log'
import { initAuth } from '@server/auth'
import { currentUser } from '@server/auth/action'
import { runAction } from '@server/testing'

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}
const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }

const lines: string[] = []
async function linkToken(page: string): Promise<string> {
  await vi.waitFor(() => expect(lines.join('\n')).toContain(page))
  const token = /token=(\S+)/.exec(lines.splice(0).join('\n'))?.[1]
  return token ?? ''
}

const env = appConfig.env
beforeAll(() => jobs.start())
afterAll(() => jobs.stop(1000))
beforeEach(() => {
  initAuth()
  lines.length = 0
  vi.spyOn(serverLog, 'info').mockImplementation((line) => void lines.push(line))
})
afterEach(() => {
  vi.restoreAllMocks()
  Object.assign(appConfig, { env })
  Object.assign(authConfig.accounts, { registration: 'open' })
})

it('criar conta manda a confirmação, e o botão da página confirma', async () => {
  expect(await runAction(signUp, { args: [{}, form(ana)] })).toEqual({ redirect: '/blog' })
  const token = await linkToken('/entrar/confirmar-email')
  const confirm = () => runAction(confirmEmail, { args: [{}, form({ token })] })
  expect(await confirm()).toEqual({ redirect: '/entrar/confirmar-email?feito' })
  expect((await confirm()).value?.error).toContain('já foi usado')
})

it('esqueci a senha: a tela diz o mesmo com e sem conta; as duas senhas têm de ser iguais', async () => {
  await runAction(currentUser, { user: ana })
  const ask = async (email: string) => {
    const { value } = await runAction(askPasswordReset, { args: [{}, form({ email })] })
    return value?.notice?.replace(email, 'X')
  }
  expect(await ask('ninguem@exemplo.com')).toContain('Se houver uma conta')
  expect(await ask(ana.email)).toBe(await ask('outro@exemplo.com'))

  const token = await linkToken('/entrar/nova-senha')
  const save = (password: string, repeated = password) =>
    runAction(saveNewPassword, { args: [{}, form({ token, password, repeated })] })
  expect((await save('nova-senha', 'nova-senhA')).value?.error).toContain('não são iguais')
  expect((await save('curta')).value?.error).toContain('6 a 72')
  expect(await save('nova-senha')).toEqual({ redirect: '/entrar/nova-senha?feito' })
  expect((await save('nova-senha')).value?.error).toContain('já foi usado')
  const args: Parameters<typeof signIn> = [{}, form({ ...ana, password: 'nova-senha' })]
  expect(await runAction(signIn, { args })).toEqual({ redirect: '/blog' })
})

it('trocar o e-mail pede a senha atual, com limite de tentativas; sem login, vai para /entrar', async () => {
  const change = (password: string, user?: typeof ana) =>
    runAction(changeEmail, { ...(user && { user }), args: [{}, form({ email: 'nova@exemplo.com', password })] })
  expect(await change(ana.password)).toEqual({ redirect: '/entrar' })
  expect(await runAction(askConfirmation)).toEqual({ redirect: '/entrar' })
  expect((await change('errada', ana)).value?.error).toBe('Senha incorreta.')
  expect((await change(ana.password, ana)).value?.notice).toContain('nova@exemplo.com')
  await linkToken('/entrar/confirmar-email')
  for (let i = 0; i < 5; i++) await change('errada', ana)
  expect((await change(ana.password, ana)).value?.error).toContain('Muitas tentativas')
})

it('em produção sem envio de e-mail: a conta é criada assim mesmo, e quem pede o link sabe que não dá', async () => {
  const error = vi.spyOn(serverLog, 'error').mockImplementation(() => {})
  Object.assign(appConfig, { env: 'production' })
  expect(await runAction(signUp, { args: [{}, form(ana)] })).toEqual({ redirect: '/blog' })
  expect(error).not.toHaveBeenCalled()
  const { value } = await runAction(askPasswordReset, { args: [{}, form({ email: ana.email })] })
  expect(value?.error).toContain('não consegue enviar e-mails')
  expect(error.mock.calls.join()).toContain('mailer')
})

it('cadastro fechado: a ação recusa mesmo sem passar pela tela', async () => {
  Object.assign(authConfig.accounts, { registration: 'closed' })
  const { value } = await runAction(signUp, { args: [{}, form(ana)] })
  expect(value?.error).toContain('não está aceitando')
})
