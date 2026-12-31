// @vitest-environment jsdom
// A marca do login é comparada com a que o servidor leu do mesmo cookie: um login próprio pode gravar outro formato.
import { afterEach, expect, it } from 'vitest'
import { LOGIN_COOKIE } from '@app/shared/login-cookie'
import { loginMark } from '@client/src/lib/login-cookie'
import { actionRequest, openAction } from '@core/plugins/built-in/rsc/action-context'

afterEach(() => {
  document.cookie = `${LOGIN_COOKIE}=; max-age=0`
})

/** O valor como a página e as partes pessoais o leem. */
function onServer(raw: string): string {
  const request = new Request('http://localhost/', { method: 'POST' })
  // Um navegador não deixa pôr `cookie` à mão; o servidor o recebe assim.
  const get = request.headers.get.bind(request.headers)
  request.headers.get = (name) => (name === 'cookie' ? `${LOGIN_COOKIE}=${raw}` : get(name))
  return openAction(request, '').run(() => actionRequest().cookies.get(LOGIN_COOKIE) ?? '')
}

it.each([
  ['ab12cd34', 'ab12cd34'],
  ['a%20b', 'a b'],
  ['%22x%22', '"x"'],
  ['"x"', 'x'],
  ['100%', '100%'],
])('cookie %s: navegador e servidor leem %s', (raw, value) => {
  document.cookie = `${LOGIN_COOKIE}=${raw}`
  expect(onServer(raw)).toBe(value)
  expect(loginMark()).toBe(value)
})
