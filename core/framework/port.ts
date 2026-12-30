import { connect } from 'net'

/**
 * Lança se algo já atende neste endereço. No Windows, `localhost` são dois endereços e um segundo servidor
 * ficaria com o que sobrou: os dois no ar, e o navegador falando com o antigo.
 */
export function assertPortFree(port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const probe = connect({ port, host })
    probe.setTimeout(1000, () => probe.destroy())
    probe.once('connect', () => {
      probe.destroy()
      reject(new Error(`EADDRINUSE: port ${port} is already in use. Stop the other server or set another PORT`))
    })
    probe.once('error', () => {})
    probe.once('close', () => resolve())
  })
}
