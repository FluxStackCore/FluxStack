'use client'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { FaArrowLeft, FaBolt } from 'react-icons/fa'

const demoNav = [
  { to: '/counter', label: 'Contadores' },
  { to: '/form', label: 'Formulário' },

  { to: '/room-chat', label: 'Chat em salas' },
  { to: '/auth', label: 'Permissões' },
  { to: '/ping-pong', label: 'Ping-pong' },
]

const demoMeta: Record<string, { title: string; description: string; note?: ReactNode }> = {
  '/counter': {
    title: 'Contadores',
    description: 'Compare estado local, estado isolado por sala e estado compartilhado em tempo real.',
  },
  '/form': {
    title: 'Formulário Live',
    description:
      'Formulário com campos sincronizados pelo servidor, com espera ao digitar e estado compartilhado pelo proxy Live.',
    note: (
      <>
        Este formulário usa <code className="text-theme">Live.use()</code>: cada campo sincroniza automaticamente com o
        servidor.
      </>
    ),
  },

  '/shared-counter': {
    title: 'Contador compartilhado',
    description: 'Uma sala global sincroniza pessoas, eventos e estado entre abas abertas ao mesmo tempo.',
    note: (
      <>
        Contador compartilhado usando <code className="text-theme">LiveRoom</code>: abra em várias abas.
      </>
    ),
  },
  '/room-chat': {
    title: 'Chat em salas',
    description: 'Chat com salas públicas, salas protegidas por senha e mensagens em tempo real.',
    note: (
      <>
        Chat com várias salas usando o sistema <code className="text-theme">$room</code>.
      </>
    ),
  },
  '/auth': {
    title: 'Permissões no Live',
    description: 'Login em Live Components, com papéis, permissões e um painel protegido.',
    note: (
      <>
        Login declarativo para Live Components com <code className="text-theme">$auth</code>.
      </>
    ),
  },
  '/ping-pong': {
    title: 'Ping-pong binário',
    description: 'Mede o tempo de ida e volta de mensagens binárias no WebSocket, com o codec msgpack.',
    note: (
      <>
        Medidor de latência com o codec binário <code className="text-theme-secondary">msgpack</code>: mensagens
        binárias no WebSocket.
      </>
    ),
  },
}

interface DemoPageProps {
  children: ReactNode
  title?: string
  description?: string
  eyebrow?: string
  note?: ReactNode
}

export function DemoPage({ children, title, description, eyebrow = 'Demonstração Live', note }: DemoPageProps) {
  const location = useLocation()
  const meta = demoMeta[location.pathname]
  const pageTitle = title ?? meta?.title ?? 'Demonstração de Live Component'
  const pageDescription = description ?? meta?.description ?? 'Veja um recurso do Live numa tela ligada ao servidor.'
  const pageNote = meta?.note ?? note

  return (
    <div className="relative min-h-[calc(100vh-128px)] overflow-hidden px-4 py-8 sm:px-6 lg:px-8">
      <div className="absolute inset-0 app-grid-bg opacity-45" />

      <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-col gap-6">
        <div className="flex flex-col gap-4">
          <Link
            to="/"
            className="inline-flex w-fit items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-gray-300 transition hover:border-white/20 hover:bg-white/[0.06] hover:text-white"
          >
            <FaArrowLeft className="h-3 w-3" />
            Início
          </Link>

          <section className="rounded-lg border border-white/10 bg-[#07070b]/75 p-5 shadow-2xl shadow-black/20 backdrop-blur sm:p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-3xl">
                <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-theme-active bg-theme-muted px-3 py-1 text-xs font-medium text-theme">
                  <FaBolt className="h-3 w-3" />
                  {eyebrow}
                </div>
                <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">{pageTitle}</h1>
                <p className="mt-3 max-w-2xl text-sm leading-7 text-gray-400 sm:text-base">{pageDescription}</p>
              </div>

              <div className="flex flex-wrap gap-2 lg:justify-end">
                {demoNav.map((item) => {
                  const active = location.pathname === item.to
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
                        active
                          ? 'border-white bg-white text-black'
                          : 'border-white/10 bg-white/[0.025] text-gray-400 hover:border-white/20 hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      {item.label}
                    </Link>
                  )
                })}
              </div>
            </div>
          </section>
        </div>

        <section className="rounded-lg border border-white/10 bg-black/20 p-3 shadow-2xl shadow-black/20 backdrop-blur sm:p-5">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center">{children}</div>
        </section>

        {pageNote && (
          <aside className="mx-auto w-full max-w-3xl rounded-lg border border-theme bg-theme-accent px-4 py-3 text-center">
            <p className="text-xs leading-6 text-gray-400 sm:text-sm">{pageNote}</p>
          </aside>
        )}
      </div>
    </div>
  )
}
