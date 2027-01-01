'use client'
// A conexão Live do app: uma só, dividida por todas as páginas, com o login de quem está no site.
import { useEffect, useRef, type ReactNode } from 'react'
import { LiveComponentsProvider, useLiveComponents, type LiveAuthOptions } from '@fluxstack/live-react'
import { loginMark, onLoginChange } from '../login-cookie'
import { LIVE_TRANSPORT } from './liveTransport'
import { offerNewVersion } from './new-version'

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

function Provider({ children }: { children?: ReactNode }) {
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

/** Refaz o login da conexão quando alguém entra ou sai, também em outra aba. */
function FollowLogin() {
  const { authenticate } = useLiveComponents()
  useEffect(() => onLoginChange(() => void authenticate(liveLogin)), [authenticate])
  return null
}

/** A conexão caiu e voltou: pode ter sido um deploy, e esta aba continua com o código antigo. */
function FollowVersion() {
  const { connected } = useLiveComponents()
  const dropped = useRef(false)
  const wasConnected = useRef(false)
  useEffect(() => {
    if (connected && dropped.current) void offerNewVersion()
    dropped.current = !connected && (dropped.current || wasConnected.current)
    wasConnected.current = connected
  }, [connected])
  return null
}

let kept = false

/**
 * Dali em diante a conexão é da aba, e não da página: fica numa raiz à parte, que a navegação não
 * toca. Só começa na primeira página com Live; quem não passa por uma não baixa nem conecta nada.
 */
async function keepOpen(): Promise<void> {
  if (kept) return
  kept = true
  const { createRoot } = await import('react-dom/client')
  const root = document.createElement('div')
  root.hidden = true
  root.dataset.liveKeepalive = ''
  document.body.append(root)
  createRoot(root).render(
    <Provider>
      <FollowLogin />
      <FollowVersion />
    </Provider>,
  )
}

export function LiveConnection({ children }: { children?: ReactNode }) {
  useEffect(() => void keepOpen(), [])
  return <Provider>{children}</Provider>
}
