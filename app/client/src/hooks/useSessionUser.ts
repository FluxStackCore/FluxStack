'use client'
// Quem está logado. As páginas são guardadas em cache e iguais para todos, então o
// nome nunca vem no HTML: o navegador pergunta depois de carregar.
import { useEffect, useState } from 'react'
import { api } from '../lib/eden-api'

/** `undefined` enquanto não sabe; `null` se ninguém entrou. Pergunta de novo quando `when` muda. */
export function useSessionUser(when?: unknown): { name: string } | null | undefined {
  const [user, setUser] = useState<{ name: string } | null>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `when` só diz a hora de perguntar de novo
  useEffect(() => {
    let current = true
    void api.auth.session
      .get()
      .then(({ data }) => {
        if (current) setUser(data?.user ?? null)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [when])
  return user
}
