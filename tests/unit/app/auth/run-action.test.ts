// runAction: a Server Action num teste, com ou sem alguém logado.
import { afterEach, expect, expectTypeOf, it } from 'vitest'
import './setup'
import { addComment, type CommentState } from '@client/src/pages/blog/actions'
import { signIn, signOut } from '@client/src/pages/entrar/actions'
import { notFound } from '@core/utils/control-flow'
import { currentPage, setLanguages } from '@core/utils/page-language'
import { actionRequest } from '@server/action'
import { currentUser } from '@server/auth/action'
import { runAction } from '@server/testing'

afterEach(() => setLanguages([]))

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}
const ana = { name: 'Ana', email: 'ana@exemplo.com', password: 'segredo123' }

it('sem `user` ninguém está logado; com ele, a ação sabe quem é', async () => {
  const args: [CommentState, FormData] = [{}, form({ slug: 'hello-world', text: 'Oi' })]
  const refused = await runAction(addComment, { args })
  expect(refused.value).toMatchObject({ needsLogin: true })
  expectTypeOf(refused.value).toEqualTypeOf<CommentState | undefined>()
  expect(await runAction(addComment, { user: ana, args })).toEqual({ value: {} })
})

it('a mesma pessoa continua a mesma, e muitas contas não esbarram no limite de cadastros', async () => {
  const id = async () => (await currentUser())?.getAuthId()
  expect((await runAction(id, { user: ana })).value).toBe((await runAction(id, { user: { email: ana.email } })).value)
  for (let i = 0; i < 25; i++) await runAction(id, { user: { email: `${i}@exemplo.com` } })
  expect((await runAction(id, { user: { email: '24@exemplo.com' } })).value).toBeDefined()
}, 60_000)

it('redirect() e notFound() são resultados; um erro comum sobe', async () => {
  await runAction(currentUser, { user: ana })
  expect(await runAction(signIn, { args: [{}, form(ana)] })).toEqual({ redirect: '/blog' })
  expect(await runAction(signOut, { user: ana })).toEqual({ redirect: '/' })
  expect(await runAction(async () => notFound())).toEqual({ notFound: true })
  await expect(runAction(async () => Promise.reject(new Error('banco fora')))).rejects.toThrow('banco fora')
})

it('a ação enxerga o endereço com o idioma, os cookies, os headers e o IP', async () => {
  setLanguages(['pt-BR', 'en'])
  const look = async () => {
    const { url, cookies, headers, ip } = actionRequest()
    return [url.pathname + url.search, currentPage(), cookies.get('tema'), headers.get('x-a'), ip]
  }
  const request = { url: '/en/blog?p=2', cookies: { tema: 'cor escura' }, headers: { 'x-a': '1' }, ip: '10.0.0.1' }
  expect((await runAction(look, request)).value).toEqual([
    '/en/blog?p=2',
    { lang: 'en', pathname: '/blog' },
    'cor escura',
    '1',
    '10.0.0.1',
  ])
})

it('chamada direto, a ação diz como testá-la', () => {
  expect(() => currentUser()).toThrow('runAction')
  expect(() => actionRequest()).toThrow('@server/testing')
})
