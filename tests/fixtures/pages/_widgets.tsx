'use client'
import { useState } from 'react'

/** Perde a contagem se for desmontado. */
export function Counter({ name }: { name: string }) {
  const [count, setCount] = useState(0)
  return (
    <button data-testid={name} onClick={() => setCount(count + 1)}>
      {name}: {count}
    </button>
  )
}

export function BreakOnClick() {
  const [broken, setBroken] = useState(false)
  if (broken) throw new Error('falha no navegador')
  return <button onClick={() => setBroken(true)}>quebrar</button>
}
