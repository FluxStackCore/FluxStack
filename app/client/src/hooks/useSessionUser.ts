'use client'
// Quem está logado. As páginas são guardadas em cache e iguais para todos, então o
// nome nunca vem no HTML: o navegador pergunta depois de carregar.
import { useEffect, useState } from 'react'
import { api } from '../lib/eden-api'
import { onLoginChange } from '../lib/login-cookie'

/** `undefined` enquanto não sabe; `null` se ninguém entrou. Pergunta de novo quando `when` muda e quando alguém entra ou sai, nesta aba ou em outra. */
export function useSessionUser(when?: unknown): { name: string } | null | undefined {
  const [user, setUser] = useState<{ name: string } | null>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `when` só diz a hora de perguntar de novo
  useEffect(() => {
    let latest = 0
    const ask = () => {
      const question = ++latest
      void api.auth.session
        .get()
        .then(({ data }) => {
          if (question === latest) setUser(data?.user ?? null)
        })
        .catch(() => {})
    }
    ask()
    const stop = onLoginChange(ask)
    return () => {
      latest = -1
      stop()
    }
  }, [when])
  return user
}
