/** Um erro do desenvolvimento, pronto para o terminal e para a tela. */
export interface DevError {
  /** Igual para o mesmo erro no mesmo lugar. */
  id: string
  /** `Página /blog`, `Rota /api/users`, `Live Component Contador.somar`. */
  title: string
  message: string
  /** O que fazer para resolver, nos erros mais comuns. */
  hint?: string | undefined
  /** Onde aconteceu, no arquivo original. */
  place?: Place | undefined
  /** As linhas em volta. */
  code?: CodeLine[] | undefined
  /** Só os arquivos do projeto. */
  stack: Frame[]
  /** O resto da pilha: framework e bibliotecas. */
  hidden: Frame[]
  causes: string[]
  /** Hidratação: o que o servidor mandou e o que o navegador montou. */
  diff?: { server: string; browser: string } | undefined
}

export interface Place {
  /** Relativo à raiz do projeto, com `/`. */
  file: string
  line: number
  column: number
}

export interface Frame extends Place {
  fn: string
}

export interface CodeLine {
  line: number
  text: string
}

/** Um erro que aconteceu no navegador, a caminho do servidor, que tem os arquivos originais. */
export interface BrowserError {
  name: string
  message: string
  stack: string
  page: string
}

/** Servidor → navegador: os erros a mostrar em `page` (null = em qualquer uma). */
export interface ShownErrors {
  page: string | null
  errors: DevError[]
}

export const EVENTS = {
  /** Navegador → servidor: a aba abriu nesta página. */
  hello: 'fluxstack:dev-hello',
  browserError: 'fluxstack:dev-browser-error',
  /** Servidor → navegador */
  show: 'fluxstack:dev-errors',
  /** Um arquivo mudou enquanto a página estava com erro: tentar de novo. */
  retry: 'fluxstack:dev-retry',
} as const
