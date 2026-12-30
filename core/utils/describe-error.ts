import { inspect } from 'util'

/**
 * Qualquer coisa lançada, como texto para o log: mensagem, pilha, causa e campos extras. No Bun, a
 * pilha de um erro criado no topo de um módulo vem sem a mensagem; o `inspect` dele a mostra.
 */
export const describeError = (error: unknown): string =>
  typeof Bun !== 'undefined' && typeof Bun.inspect === 'function' ? Bun.inspect(error) : inspect(error)
