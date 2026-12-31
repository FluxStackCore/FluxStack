// FluxStack: app/client/src/live/Estoque.tsx
'use client'
import { Live } from '@/core/client'
import { LiveEstoque } from '@/tests/fixtures/vindo-do-next/server/live/LiveEstoque'

export function Estoque() {
  const estoque = Live.use(LiveEstoque)
  return (
    <button onClick={() => estoque.vender()} disabled={!estoque.$ready}>
      Restam {estoque.$state.unidades}
    </button>
  )
}
