'use client'
import { useState } from 'react'
import { Script } from '@client/src/framework/Script'

export function Widget() {
  const [events, setEvents] = useState<string[]>([])
  const note = (event: string) => () => setEvents((all) => [...all, event])
  return (
    <>
      <Script src="/fora/widget.js" onLoad={note('carregou')} onReady={note('pronto')} />
      <Script src="/fora/widget.js" onReady={note('pronto 2')} />
      <Script src="/fora/falha.js" onReady={note('nunca')} onError={note('falhou')} />
      <output data-testid="eventos">{events.join(', ')}</output>
    </>
  )
}
