'use client'
import type { ErrorPageProps } from '@client/src/framework/routes'

export default function Falhou({ error }: ErrorPageProps) {
  return <p className="da-falha">{error.message}</p>
}
