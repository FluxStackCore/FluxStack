'use client'
// Barreiras do client para `_error`, `_not-found` e redirect().
//
// O servidor resolve quase tudo antes de enviar (ver render-route.tsx). Elas
// tratam o que acontece DEPOIS: erro dentro de um <Suspense> que já foi enviado,
// ou no próprio navegador.
import { Component, useEffect, type ComponentType, type ReactNode } from 'react'
import type { Href } from '../../utils/href'
import { usePageLang, usePathname } from './address'
import { errorDigest, isControlFlow, isNotFound, parseRedirect } from './control-flow'
import { navigate, refresh } from './navigation'
import type { ErrorPageProps } from './route-table'
import { textsIn } from './texts'

/** Erro já tratado no servidor, em forma serializável. */
export interface ServerError {
  message: string
  digest?: string | undefined
}

interface CatchProps {
  handles: (error: unknown) => boolean
  render: (error: unknown) => ReactNode
  initialError?: unknown
  children?: ReactNode
}

interface CatchState {
  failure: { error: unknown } | null
  children: ReactNode
}

class Catch extends Component<CatchProps, CatchState> {
  override state: CatchState = {
    failure: this.props.initialError ? { error: this.props.initialError } : null,
    children: this.props.children,
  }

  static getDerivedStateFromError(error: unknown): Partial<CatchState> {
    return { failure: { error } }
  }

  // `children` só muda quando chega outra página do servidor: aí vale tentar de novo.
  static getDerivedStateFromProps(props: CatchProps, state: CatchState): Partial<CatchState> | null {
    if (props.children === state.children) return null
    return { children: props.children, failure: props.initialError ? { error: props.initialError } : null }
  }

  override render() {
    const { failure } = this.state
    if (!failure) return this.props.children
    if (!this.props.handles(failure.error)) throw failure.error
    return this.props.render(failure.error)
  }
}

function toError(error: unknown, lang: string | undefined): ErrorPageProps['error'] {
  const digest = errorDigest(error)
  // Com digest, veio do servidor: em produção o React troca a mensagem por um código dele.
  if (digest && !import.meta.env.DEV) return Object.assign(new Error(textsIn(lang).notBuilt), { digest })
  if (error instanceof Error) return error
  const { message } = error as Partial<ServerError>
  return Object.assign(new Error(message ?? String(error)), digest ? { digest } : {})
}

export function ErrorBoundary({
  ErrorPage,
  serverError,
  lang,
  children,
}: {
  ErrorPage: ComponentType<ErrorPageProps>
  lang?: string | undefined
  serverError?: ServerError | undefined
  children?: ReactNode
}) {
  const pageLang = usePageLang()
  return (
    <Catch
      initialError={serverError}
      handles={(error) => !isControlFlow(error)}
      render={(error) => <ErrorPage error={toError(error, pageLang)} reset={refresh} lang={lang} />}
    >
      {children}
    </Catch>
  )
}

export function NotFoundBoundary({ fallback, children }: { fallback: ReactNode; children?: ReactNode }) {
  return (
    <Catch handles={isNotFound} render={() => fallback}>
      {children}
    </Catch>
  )
}

function GoTo({ url, children }: { url: string; children?: ReactNode }) {
  useEffect(() => navigate(url as Href, { replace: true, redirect: true }), [url])
  return children
}

/** redirect() depois do início do envio: mostra `fallback` até a outra página chegar. */
export function RedirectBoundary({ fallback, children }: { fallback?: ReactNode; children?: ReactNode }) {
  return (
    <Catch
      handles={(error) => parseRedirect(error) !== null}
      render={(error) => <GoTo url={parseRedirect(error)?.url ?? '/'}>{fallback}</GoTo>}
    >
      {children}
    </Catch>
  )
}

/**
 * Em volta de uma parte pessoal (./personal.tsx): o que falhar nela fica nela. redirect() leva à outra página;
 * erro e notFound() deixam o `fallback`. `children` tem de ser o que veio do servidor: é a troca dele que desfaz o erro.
 */
export function PartBoundary({ fallback, children }: { fallback?: ReactNode; children?: ReactNode }) {
  return (
    <Catch
      handles={() => true}
      render={(error) => {
        const target = parseRedirect(error)
        return target ? <GoTo url={target.url}>{fallback}</GoTo> : fallback
      }}
    >
      {children}
    </Catch>
  )
}

/** Tela de erro usada quando nenhum `_error.tsx` cobre a página. O estilo das duas está em ./default-screen.css. */
export function DefaultErrorPage({ error, reset }: ErrorPageProps) {
  const texts = textsIn(usePageLang())
  return (
    <div className="fluxstack-screen">
      <h1>{texts.failed}</h1>
      <p>{error.message}</p>
      {error.digest && (
        <p className="fluxstack-screen-code">
          {texts.code}: {error.digest}
        </p>
      )}
      <button type="button" onClick={reset}>
        {texts.retry}
      </button>
    </div>
  )
}

/** Sem um `_not-found.tsx`. Daqui, do navegador: vai em toda página, e como server component iria inteira no HTML de cada uma. */
export function DefaultNotFound() {
  const lang = usePageLang()
  const texts = textsIn(lang)
  const inLanguage = usePathname().split('/')[1] === lang
  return (
    <div className="fluxstack-screen">
      <h1 className="fluxstack-screen-404">404</h1>
      <p>{texts.missing}</p>
      <a href={inLanguage ? `/${lang}` : '/'}>{texts.home}</a>
    </div>
  )
}
