import { useState, useEffect, useRef } from 'react'
import { Routes, Route, useLocation, useNavigationType } from 'react-router'
import { api } from './lib/eden-api'
import { LiveComponentsProvider, useLiveComponents } from '@/core/client'
import { LIVE_TRANSPORT } from './framework/liveTransport'
import { executeHook } from './lib/plugin-hooks'
import { FormDemo } from './live/FormDemo'
import { CounterDemo } from './live/CounterDemo'

import { RoomChatDemo } from './live/RoomChatDemo'
import { SharedCounterDemo } from './live/SharedCounterDemo'
import { AuthDemo } from './live/AuthDemo'
import { PingPongDemo } from './live/PingPongDemo'
import { AppLayout } from './components/AppLayout'
import { DemoPage } from './components/DemoPage'
import { HomePage } from './pages/HomePage'
import { ApiTestPage } from './pages/ApiTestPage'

function NotFoundPage() {
  // SSR-safe: useLocation funciona no server (StaticRouter) e no client,
  // diferente de window.location que quebra durante renderToString.
  const { pathname } = useLocation()
  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-4">
      <h1 className="text-6xl font-black text-white mb-4">404</h1>
      <p className="text-xl text-gray-400 mb-6">Pagina nao encontrada</p>
      <p className="text-sm text-gray-500 mb-8">
        O caminho <code className="text-theme">{pathname}</code> nao existe.
      </p>
      <a
        href="/"
        className="px-6 py-3 rounded-xl bg-theme-muted border border-theme-active text-theme hover:bg-theme-muted transition-all"
      >
        Voltar ao inicio
      </a>
    </div>
  )
}

function decodeHash(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return hash.slice(1)
  }
}

/** Um link abre a página no topo, ou no `#trecho`. Em voltar e avançar, o navegador devolve a posição. */
function ScrollOnNavigate() {
  const { pathname, hash } = useLocation()
  const type = useNavigationType()
  // biome-ignore lint/correctness/useExhaustiveDependencies: `pathname` diz que a página mudou
  useEffect(() => {
    if (type === 'POP') return
    window.scrollTo(0, 0)
    if (hash) document.getElementById(decodeHash(hash))?.scrollIntoView()
  }, [pathname, hash, type])
  return null
}

/**
 * Executes the 'onLiveConnect' plugin hook once when
 * the LiveComponents WebSocket connection is established.
 */
function PluginHookExecutor() {
  const { connected, getWebSocket } = useLiveComponents()
  const firedRef = useRef(false)

  useEffect(() => {
    if (connected && !firedRef.current) {
      firedRef.current = true

      executeHook('onLiveConnect', { connected, getWebSocket }).catch(() => {})
    }
    if (!connected) {
      firedRef.current = false
    }
  }, [connected, getWebSocket])

  return null
}

function AppContent() {
  const [apiStatus, setApiStatus] = useState<'checking' | 'online' | 'offline'>('checking')
  const [apiResponse, setApiResponse] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: só ao abrir a página
  useEffect(() => {
    checkApiStatus()
  }, [])

  const checkApiStatus = async () => {
    try {
      const { error } = await api.health.get()
      setApiStatus(error ? 'offline' : 'online')
    } catch {
      setApiStatus('offline')
    }
  }

  const testHealthCheck = async () => {
    setIsLoading(true)
    try {
      const { data, error } = await api.health.get()
      setApiResponse(JSON.stringify(error ?? data, null, 2))
    } catch (e) {
      setApiResponse(`Error: ${e}`)
    }
    setIsLoading(false)
  }

  const testGetUsers = async () => {
    setIsLoading(true)
    try {
      const { data, error } = await api.users.get()
      setApiResponse(JSON.stringify(error ?? data, null, 2))
    } catch (e) {
      setApiResponse(`Error: ${e}`)
    }
    setIsLoading(false)
  }

  const testCreateUser = async () => {
    setIsLoading(true)
    try {
      const { data, error } = await api.users.post({
        name: `Test User ${Date.now()}`,
        email: `test${Date.now()}@example.com`,
      })
      setApiResponse(JSON.stringify(error ?? data, null, 2))
    } catch (e) {
      setApiResponse(`Error: ${e}`)
    }
    setIsLoading(false)
  }

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<HomePage apiStatus={apiStatus} />} />
        <Route
          path="/api-test"
          element={
            <ApiTestPage
              apiResponse={apiResponse}
              isLoading={isLoading}
              onHealth={testHealthCheck}
              onGetUsers={testGetUsers}
              onCreateUser={testCreateUser}
            />
          }
        />
        <Route
          path="/form"
          element={
            <DemoPage
              title="Live Form"
              description="Formulario com campos sincronizados pelo servidor, debounce e estado compartilhado pelo proxy Live."
              note={
                <>
                  Este formulario usa <code className="text-theme">Live.use()</code> - cada campo sincroniza
                  automaticamente com o servidor.
                </>
              }
            >
              <FormDemo />
            </DemoPage>
          }
        />
        <Route
          path="/counter"
          element={
            <DemoPage
              title="Counters"
              description="Compare estado local, estado isolado por sala e estado compartilhado em tempo real."
            >
              <CounterDemo />
            </DemoPage>
          }
        />
        <Route
          path="/shared-counter"
          element={
            <DemoPage
              title="Shared Counter"
              description="Uma sala global sincroniza usuarios, eventos e estado entre abas abertas ao mesmo tempo."
              note={
                <>
                  Contador compartilhado usando <code className="text-theme">LiveRoom</code> - abra em varias abas.
                </>
              }
            >
              <SharedCounterDemo />
            </DemoPage>
          }
        />
        <Route
          path="/room-chat"
          element={
            <DemoPage
              note={
                <>
                  Chat com múltiplas salas usando o sistema <code className="text-theme">$room</code>.
                </>
              }
            >
              <RoomChatDemo />
            </DemoPage>
          }
        />
        <Route
          path="/auth"
          element={
            <DemoPage
              note={
                <>
                  🔒 Sistema de autenticação declarativo para Live Components com{' '}
                  <code className="text-theme">$auth</code>!
                </>
              }
            >
              <AuthDemo />
            </DemoPage>
          }
        />
        <Route
          path="/ping-pong"
          element={
            <DemoPage
              note={
                <>
                  Latency demo com <code className="text-theme-secondary">msgpack</code> binary codec - mensagens
                  binárias no WebSocket!
                </>
              }
            >
              <PingPongDemo />
            </DemoPage>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}

function App() {
  // Sem `url`: o WebSocket usa auto-detect (mesma origem da página). Acesse o
  // app pela porta do Elysia (3000) — ele serve frontend (proxy Vite) + API +
  // WS na mesma origem, então o WS resolve para ws(s)://<host>/api/live/ws.
  // (Acessar o Vite cru na 5173 não tem WS Live — entre sempre pela 3000.)
  return (
    <LiveComponentsProvider
      transport={LIVE_TRANSPORT}
      autoConnect={true}
      reconnectInterval={1000}
      heartbeatInterval={30000}
      debug={false}
    >
      <PluginHookExecutor />
      <ScrollOnNavigate />
      <AppContent />
    </LiveComponentsProvider>
  )
}

export default App
