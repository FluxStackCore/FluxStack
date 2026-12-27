'use client'
import type { ErrorPageProps } from '@client/src/framework/routes'

export default function RootError({ error, reset }: ErrorPageProps) {
  return (
    <div data-testid="erro-raiz">
      erro raiz: {error.message} [{error.digest}] <button onClick={reset}>repetir</button>
    </div>
  )
}
