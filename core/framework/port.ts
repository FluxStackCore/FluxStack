import { lookup } from 'dns/promises'
import { connect } from 'net'

/**
 * Algo já atende neste endereço? `localhost` são dois (127.0.0.1 e ::1), e um segundo servidor ficaria com o que
 * sobrou: os dois no ar, e o navegador falando com o antigo.
 */
export async function isAnswering(port: number, host: string): Promise<boolean> {
  const addresses = await lookup(host, { all: true }).catch(() => [])
  const busy = await Promise.all(addresses.map(({ address }) => answers(port, address)))
  return busy.includes(true)
}

/** Lança se algo já atende neste endereço. */
export async function assertPortFree(port: number, host: string): Promise<void> {
  if (await isAnswering(port, host)) {
    throw new Error(`EADDRINUSE: a porta ${port} já está em uso. Pare o outro servidor ou escolha outra em PORT`)
  }
}

function answers(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = connect({ port, host })
    probe.setTimeout(1000, () => probe.destroy())
    probe.once('connect', () => {
      resolve(true)
      probe.destroy()
    })
    probe.once('error', () => {})
    probe.once('close', () => resolve(false))
  })
}
