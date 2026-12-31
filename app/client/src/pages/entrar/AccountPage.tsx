// A moldura das telas de conta: /entrar, as abertas pelos links do e-mail e /conta.
import type { ReactNode } from 'react'

export function AccountPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="relative min-h-[calc(100vh-57px)] px-4 py-10">
      <div className="absolute inset-0 app-grid-bg opacity-70" />
      <div className="relative z-10 mx-auto max-w-3xl">
        <h1 className="text-4xl font-semibold text-white">{title}</h1>
        {children}
      </div>
    </div>
  )
}
