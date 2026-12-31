'use client'
// Como o cliente do Better Auth: guarda o `fetch` ao ser importada, antes de qualquer pedido, e não usa o `api`.
import { useState } from 'react'

const guardado = globalThis.fetch

export function Pedidos() {
  const [status, setStatus] = useState('')
  const enviar = async () => {
    const resposta = await guardado('/api/auth/logout', { method: 'POST' })
    setStatus(String(resposta.status))
  }
  return (
    <button type="button" onClick={enviar}>
      gravar {status}
    </button>
  )
}
