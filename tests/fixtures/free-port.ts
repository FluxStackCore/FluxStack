import { createServer, type AddressInfo } from 'net'

/** Uma porta que o sistema diz estar livre agora. Sorteada, de vez em quando caía numa ocupada, e o servidor não ligava. */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => resolve(port))
    })
  })
}
