// Saber, no navegador, que alguém entrou ou saiu, nesta aba ou em outra. A sessão é httpOnly; o servidor grava
// ao lado dela uma marca que muda a cada login e some ao sair (app/shared/login-cookie.ts).
import { cookieValue } from '@core/utils/cookie-value'
import { LOGIN_COOKIE } from '@app/shared/login-cookie'

/** Vazia se ninguém entrou. Ter uma não garante que a sessão ainda vale: isso só o servidor sabe. */
export function loginMark(): string {
  const cookie = document.cookie.split('; ').find((part) => part.startsWith(`${LOGIN_COOKIE}=`))
  return cookieValue(cookie?.slice(LOGIN_COOKIE.length + 1) ?? '')
}

const listeners = new Set<() => void>()
let seen: string | undefined

function check(): void {
  const mark = loginMark()
  if (mark === seen) return
  seen = mark
  for (const listener of listeners) listener()
}

/** Chama `listener` quando alguém entra, sai ou troca de conta. Devolve como parar. */
export function onLoginChange(listener: () => void): () => void {
  if (seen === undefined) {
    seen = loginMark()
    // Só existe em HTTPS e localhost; sem ela, olha de segundo em segundo.
    if ('cookieStore' in window) window.cookieStore.addEventListener('change', check)
    else setInterval(check, 1000)
    window.addEventListener('pageshow', check) // de volta do cache de voltar/avançar
  }
  listeners.add(listener)
  return () => listeners.delete(listener)
}
