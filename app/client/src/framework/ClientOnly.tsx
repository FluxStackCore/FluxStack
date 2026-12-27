'use client'
// ClientOnly — adia a renderização dos filhos até DEPOIS da hidratação.
// Para o que só funciona no navegador (canvas, mapas, `window` no render). O HTML
// traz o `fallback`. Live Components não precisam disto: Live.use() roda no SSR.
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'

export function ClientOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return <>{mounted ? children : fallback}</>
}
