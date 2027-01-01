'use client'
// O lugar de uma parte pessoal (./personal.tsx) na página: o `fallback` até ela chegar, e de novo quando quem
// está no navegador deixa de ser a pessoa para quem ela foi montada.
import { startTransition, Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { PartBoundary } from './boundaries'
import { loginMark } from '../login-cookie'

interface Shown {
  node: ReactNode
  /** O login para quem o servidor a montou (core/client/login-cookie.ts). */
  login: string
}

const subscribe = (notify: () => void) => window.__rscRouter?.subscribe(notify) ?? (() => {})

export function PersonalPart({ id, fallback }: { id: string; fallback?: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null)
  const view = useSyncExternalStore(
    subscribe,
    () => window.__rscRouter?.view() ?? 0,
    () => 0,
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: `view` diz quando pedir de novo
  useEffect(() => {
    const router = window.__rscRouter
    if (!router) return
    let wanted = true
    router.parts().then(
      ({ login, parts }) => {
        if (!wanted) return
        // Montadas para outro login (trocado em outra aba): o roteador já as pediu de novo.
        if (login !== loginMark()) return setShown(null)
        if (!(id in parts)) return router.missingPart()
        startTransition(() => setShown({ node: parts[id], login }))
      },
      (error: unknown) => console.error('A parte pessoal da página não carregou', error),
    )
    return () => {
      wanted = false
    }
  }, [id, view])

  // Enquanto a nova não chega, a anterior fica, se ainda é da mesma pessoa: sem piscar a cada página.
  if (!shown || shown.login !== loginMark()) return fallback
  return (
    <Suspense fallback={fallback}>
      <PartBoundary fallback={fallback}>{shown.node}</PartBoundary>
    </Suspense>
  )
}
