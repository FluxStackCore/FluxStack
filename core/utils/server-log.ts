import { processSingleton } from '@core/utils/process-singleton'

type Write = (message: string) => void

/**
 * O log do servidor, também para o código que roda na cópia das páginas e Server Actions. O framework
 * liga aqui o logger ao iniciar; sem servidor (build, testes) sai no console.
 */
export const serverLog = processSingleton('server-log', (): { info: Write; warn: Write; error: Write } => ({
  info: (message) => console.log(message),
  warn: (message) => console.warn(message),
  error: (message) => console.error(message),
}))
