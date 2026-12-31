'use client'
import { useState, type ReactNode } from 'react'
import { Live, useLiveComponents } from '@/core/client'
import { LiveCounter } from '@server/live/LiveCounter'
import { LiveAdminPanel } from '@server/live/LiveAdminPanel'
import { FaKey, FaLock, FaShieldHalved, FaUserPlus, FaUsers } from 'react-icons/fa6'
import { liveErrorOf, liveErrorText } from '../lib/live-errors'

/**
 * Os tokens do DevAuthProvider. O servidor só os aceita fora de produção (app/server/auth/DevAuthProvider.ts), e a
 * tela segue o build, igual para todos: a do `bun run dev` os oferece, a do `bun run build` mostra o login do site.
 */
const DEV_TOKENS = ['admin-token', 'user-token', 'mod-token']

function PublicCounter() {
  const counter = Live.use(LiveCounter, {
    room: 'public-counter',
    initialState: LiveCounter.defaultState,
    persistState: false,
  })

  // Sem componente no servidor (ainda conectando ou queda), as actions são recusadas.
  const ready = counter.$ready

  return (
    <section className="rounded-lg border border-white/10 bg-[#07070b]/85 p-5 shadow-2xl shadow-black/20">
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-xs text-emerald-200">
            Público
          </span>
          <h2 className="mt-4 text-xl font-semibold text-white">Contador público</h2>
          <p className="mt-2 text-sm leading-6 text-gray-400">
            Monta sem login e mostra se a conexão está autenticada.
          </p>
        </div>
        <FaUsers className="text-theme" />
      </div>

      <div className="flex items-center justify-between rounded-lg border border-white/10 bg-black/30 p-4">
        <button
          onClick={() => counter.decrement()}
          aria-label="Diminuir o contador público"
          disabled={!ready}
          className="h-10 w-10 rounded-lg border border-white/10 bg-white/[0.03] text-white disabled:opacity-50"
        >
          -
        </button>
        <span className="bg-theme-gradient bg-clip-text text-5xl font-semibold text-transparent">
          {counter.$state.count}
        </span>
        <button
          onClick={() => counter.increment()}
          aria-label="Aumentar o contador público"
          disabled={!ready}
          className="h-10 w-10 rounded-lg bg-white text-black disabled:opacity-50"
        >
          +
        </button>
      </div>

      <div className="mt-4 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-xs text-gray-400">
        $authenticated: <code className="text-amber-200">{String(counter.$authenticated)}</code>
      </div>
    </section>
  )
}

function AdminPanel() {
  const [newUserName, setNewUserName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const panel = Live.use(LiveAdminPanel, { persistState: false })

  if (panel.$errorCode === 'AUTH_DENIED') {
    return (
      <section className="rounded-lg border border-red-400/20 bg-red-400/10 p-5">
        <div className="mb-3 flex items-center gap-2 text-red-200">
          <FaLock />
          <h2 className="text-lg font-semibold">Painel de admin trancado</h2>
        </div>
        <p className="text-sm leading-6 text-red-100/80">{liveErrorText(panel.$errorCode, panel.$error)}</p>
        <p className="mt-2 text-xs text-gray-400">
          {import.meta.env.DEV ? (
            <>
              Use <code className="text-red-100">admin-token</code> para montar este componente protegido.
            </>
          ) : (
            <>
              Entre no site com uma conta de papel <code className="text-red-100">admin</code> para montar este
              componente protegido. Quem dá o papel é <code className="text-red-100">bun run cli make:admin</code>, que
              precisa de um projeto com banco: uma conta guardada na memória do servidor não o recebe.
            </>
          )}
        </p>
      </section>
    )
  }

  // Protegido: nada dele aparece antes de o servidor aceitar (nem no HTML inicial).
  if (panel.$componentId === null) {
    return (
      <section className="rounded-lg border border-white/10 bg-[#07070b]/85 p-5">
        <div className="flex items-center gap-3 text-sm text-gray-400">
          <div className="h-4 w-4 rounded-full border-2 border-theme border-t-transparent animate-spin" />
          {panel.$error ? liveErrorText(panel.$errorCode, panel.$error) : 'Montando o componente protegido...'}
        </div>
      </section>
    )
  }

  const handleAddUser = async () => {
    if (!newUserName.trim()) return
    try {
      await panel.addUser({ name: newUserName.trim(), role: 'user' })
      setNewUserName('')
      setError(null)
    } catch (e) {
      setError(liveErrorOf(e))
    }
  }

  const handleDeleteUser = async (userId: string) => {
    try {
      await panel.deleteUser({ userId })
      setError(null)
    } catch (e) {
      setError(liveErrorOf(e))
    }
  }

  return (
    <section className="rounded-lg border border-white/10 bg-[#07070b]/85 p-5 shadow-2xl shadow-black/20">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <span className="rounded-full border border-theme-active bg-theme-muted px-2.5 py-1 text-xs text-theme">
            Protegido
          </span>
          <h2 className="mt-4 text-xl font-semibold text-white">Painel de admin</h2>
          <p className="mt-2 text-sm leading-6 text-gray-400">
            Exige o papel <code className="text-theme">admin</code> e as permissões de cada ação.
          </p>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-right text-xs text-gray-400">
          <div>
            User: <span className="text-emerald-200">{panel.$state.currentUser || '...'}</span>
          </div>
          <div className="mt-1">
            Roles: <span className="text-amber-200">{panel.$state.currentRoles?.join(', ') || '...'}</span>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-400/20 bg-red-400/10 px-3 py-2 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      <div className="space-y-2">
        {(panel.$state.users ?? []).map((user) => (
          <div
            key={user.id}
            className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2"
          >
            <div>
              <p className="text-sm font-medium text-white">{user.name}</p>
              <p className="text-xs text-gray-400">{user.role}</p>
            </div>
            <button
              onClick={() => handleDeleteUser(user.id)}
              className="rounded-lg border border-red-400/20 bg-red-400/10 px-3 py-1.5 text-xs font-medium text-red-200 transition hover:bg-red-400/15"
              aria-label={`Apagar ${user.name}`}
              title="Exige a permissão users.delete"
            >
              Apagar
            </button>
          </div>
        ))}
      </div>

      <div className="mt-4 flex gap-2">
        <input
          value={newUserName}
          onChange={(e) => setNewUserName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAddUser()}
          placeholder="Nome do usuário..."
          aria-label="Nome do usuário"
          className="min-w-0 flex-1 input-theme"
        />
        <button
          onClick={handleAddUser}
          className="inline-flex h-11 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-black transition hover:bg-gray-200"
        >
          <FaUserPlus className="h-3.5 w-3.5" />
          Adicionar
        </button>
      </div>

      {(panel.$state.audit?.length ?? 0) > 0 && (
        <div className="mt-5 border-t border-white/10 pt-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-300">Registro de ações</h3>
            <button
              onClick={() => panel.clearAudit()}
              className="rounded bg-white/[0.04] px-2 py-1 text-xs text-gray-400"
            >
              Limpar
            </button>
          </div>
          <div className="max-h-32 space-y-1 overflow-auto">
            {(panel.$state.audit ?? []).map((entry, i) => (
              <div key={i} className="text-xs text-gray-400">
                <span className="text-gray-400">{new Date(entry.timestamp).toLocaleTimeString()}</span>{' '}
                <span className="text-blue-300">{entry.action}</span> por{' '}
                <span className="text-emerald-300">{entry.performedBy}</span>
                {entry.target && (
                  <>
                    {' '}
                    em <span className="text-amber-300">{entry.target}</span>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

function TokenLogin() {
  const { authenticated, authenticate } = useLiveComponents()
  const [token, setToken] = useState('')
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const [refused, setRefused] = useState(false)
  const [wasAuthenticated, setWasAuthenticated] = useState(authenticated)

  // Quem entrou, por aqui ou pelo site em outra aba, já resolveu: o aviso não volta quando sair.
  if (authenticated !== wasAuthenticated) {
    setWasAuthenticated(authenticated)
    if (authenticated) setRefused(false)
  }

  const changeToken = (value: string) => {
    setToken(value)
    setRefused(false)
  }

  const handleLogin = async () => {
    if (!token.trim()) return
    setIsLoggingIn(true)
    setRefused(false)
    // `false`: o servidor não aceitou, e a conexão ficou sem login nenhum.
    setRefused(!(await authenticate({ token: token.trim() })))
    setIsLoggingIn(false)
  }

  const handleLogout = () => {
    changeToken('')
    // Credenciais vazias = logout. Reconectar não serve: a conexão entra de novo com o último token aceito.
    void authenticate({})
  }

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          value={token}
          onChange={(e) => changeToken(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
          placeholder={DEV_TOKENS.join(', ')}
          aria-label="Token"
          className="min-w-0 flex-1 input-theme"
        />
        <button
          onClick={handleLogin}
          disabled={isLoggingIn}
          className="h-11 rounded-lg bg-white px-5 text-sm font-semibold text-black transition hover:bg-gray-200 disabled:opacity-50"
        >
          {isLoggingIn ? 'Autenticando...' : 'Entrar'}
        </button>
        {authenticated && (
          <button
            onClick={handleLogout}
            className="h-11 rounded-lg border border-red-400/20 bg-red-400/10 px-5 text-sm font-semibold text-red-200 transition hover:bg-red-400/15"
          >
            Sair
          </button>
        )}
      </div>

      {refused && !authenticated && (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-red-400/20 bg-red-400/10 px-3 py-2 text-sm leading-6 text-red-200"
        >
          Token recusado: a conexão ficou anônima. Valem {DEV_TOKENS.join(', ')}; com{' '}
          <code className="text-red-100">DEV_AUTH_ENABLED=false</code>, nenhum.
        </p>
      )}

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        {DEV_TOKENS.map((value) => (
          <button
            key={value}
            onClick={() => changeToken(value)}
            className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-gray-300 transition hover:bg-white/[0.06]"
          >
            {value}
          </button>
        ))}
      </div>
    </>
  )
}

function AuthControls({ siteLogin }: { siteLogin?: ReactNode }) {
  const { authenticated } = useLiveComponents()

  return (
    <section className="rounded-lg border border-white/10 bg-[#07070b]/85 p-5 shadow-2xl shadow-black/20">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-theme-active bg-theme-muted px-3 py-1 text-xs text-theme">
            <FaKey className="h-3 w-3" />
            Login na conexão
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-white">Autentique a conexão Live</h2>
          <p className="mt-2 text-sm leading-6 text-gray-400">
            {import.meta.env.DEV
              ? 'Escolha um token de desenvolvimento: os componentes protegidos montam de novo com o novo login.'
              : 'A conexão entra com a conta de quem entrou no site: os componentes protegidos montam de novo a cada login.'}
          </p>
        </div>
        <span
          role="status"
          className={`inline-flex w-fit items-center gap-2 rounded-full border px-3 py-1 text-xs ${
            authenticated
              ? 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200'
              : 'border-white/10 bg-white/[0.03] text-gray-400'
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${authenticated ? 'bg-emerald-300' : 'bg-gray-500'}`} />
          {authenticated ? 'Autenticado' : 'Anônimo'}
        </span>
      </div>

      {import.meta.env.DEV && <TokenLogin />}

      <p className="mt-4 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-2 text-xs leading-5 text-gray-400 [&_a]:font-semibold [&_a]:text-white [&_a]:underline">
        {import.meta.env.DEV
          ? 'Em produção estes tokens não valem: lá a conexão entra com a conta de quem entrou no site.'
          : 'Os tokens de demonstração só valem em desenvolvimento.'}{' '}
        {siteLogin ?? (
          <>
            Para entrar no site: <code className="text-theme">POST /api/auth/login</code>.
          </>
        )}
      </p>
    </section>
  )
}

/** `siteLogin`: o link para a tela de login do site, onde há uma (no modelo, a página /entrar). */
export function AuthDemo({ siteLogin }: { siteLogin?: ReactNode }) {
  return (
    <div className="w-full max-w-5xl space-y-4">
      <AuthControls siteLogin={siteLogin} />

      <div className="grid gap-4 lg:grid-cols-[0.82fr_1.18fr]">
        <PublicCounter />
        <AdminPanel />
      </div>

      <section className="grid gap-3 rounded-lg border border-white/10 bg-black/25 p-4 text-xs text-gray-400 md:grid-cols-3">
        <div className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
          <FaShieldHalved className="mb-3 text-theme" />
          <p className="font-semibold text-gray-300">Proteção do componente</p>
          <code className="mt-2 block text-theme">static auth = {'{ required: true }'}</code>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
          <FaLock className="mb-3 text-theme" />
          <p className="font-semibold text-gray-300">Proteção da ação</p>
          <code className="mt-2 block text-theme">permissions: ['users.delete']</code>
        </div>
        <div className="rounded-lg border border-white/10 bg-white/[0.025] p-3">
          <FaKey className="mb-3 text-theme" />
          <p className="font-semibold text-gray-300">Login no navegador</p>
          <code className="mt-2 block text-theme">authenticate({'{ token }'})</code>
        </div>
      </section>
    </div>
  )
}
