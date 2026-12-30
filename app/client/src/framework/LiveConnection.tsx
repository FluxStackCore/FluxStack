'use client'
// A conexão Live do app: uma só, dividida por todas as páginas, com o login de quem está no site.
import { useEffect, type ReactNode } from 'react'
import { LiveComponentsProvider, useLiveComponents, type LiveAuthOptions } from '@/core/client'
import { loginMark, onLoginChange } from '../lib/login-cookie'
import { LIVE_TRANSPORT } from './liveTransport'

const ATTEMPTS = 4
const RETRY_MS = 500

/** Chamada a cada conexão: troca o cookie de sessão por um bilhete de uso único (app/server/auth/live.ts). */
async function liveLogin(): Promise<LiveAuthOptions> {
  if (!loginMark()) return {}
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch('/api/auth/live-ticket', { cache: 'no-store' })
      if (!response.ok) throw new Error(`live-ticket: ${response.status}`)
      const { ticket } = (await response.json()) as { ticket: string | null }
      return ticket ? { ticket } : {}
    } catch (error) {
      // No meio de um deploy a conexão pode abrir antes de a API responder.
      if (attempt === ATTEMPTS) throw error
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
    }
  }
}

export function LiveConnection({ children }: { children?: ReactNode }) {
  return (
    <LiveComponentsProvider
      transport={LIVE_TRANSPORT}
      auth={liveLogin}
      autoConnect
      reconnectInterval={1000}
      heartbeatInterval={30000}
    >
      {children}
    </LiveComponentsProvider>
  )
}

/** Refaz o login da conexão quando alguém entra ou sai, também em outra aba. Um por página aberta. */
export function FollowLogin() {
  const { authenticate } = useLiveComponents()
  useEffect(() => onLoginChange(() => void authenticate(liveLogin)), [authenticate])
  return null
}
