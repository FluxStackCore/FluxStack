/**
 * Abre a porta do Vite sem a prova que ele faz antes. Para saber se a porta está livre, o Vite liga nela um servidor de
 * teste e espera ele fechar; o servidor só fecha quando a última conexão termina. Com uma página aberta, o navegador
 * tenta voltar a cada instante: se a conexão cai nesse servidor, o Vite espera para sempre, e o `bun run dev` não volta.
 */
import { networkInterfaces } from 'os'
import type { Plugin, ResolvedServerUrls } from 'vite'
import { assertPortFree } from '../framework/port'

/** Os endereços em que o Vite atende, como ele os diria: servem para abrir o navegador e para mostrar no terminal. */
function serverUrls(origin: (host: string) => string, hostname: string | undefined): ResolvedServerUrls {
  if (hostname !== undefined && !/^(?:0\.0\.0\.0|[0:]+)$/.test(hostname)) {
    const url = origin(hostname.includes(':') ? `[${hostname}]` : hostname)
    const local = /^(?:localhost|127\.|::1$)/.test(hostname)
    return { local: local ? [url] : [], network: local ? [] : [url] }
  }
  const outside = Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter(({ family, internal }) => family === 'IPv4' && !internal)
  return { local: [origin('localhost')], network: outside.map(({ address }) => origin(address)) }
}

export function viteListenPlugin(): Plugin {
  return {
    name: 'fluxstack:listen',
    apply: 'serve',
    configureServer(server) {
      const { httpServer } = server
      // Sem a porta exata, é a prova que acha a próxima livre.
      if (!httpServer || !server.config.server.strictPort) return
      const { port: configured, host, https, open } = server.config.server
      // Também o religar do Vite, quando o vite.config.ts muda, passa por aqui.
      server.listen = async (port = configured, isRestart) => {
        const hostname = typeof host === 'string' ? host : host ? undefined : 'localhost'
        const taken = await assertPortFree(port, hostname ?? 'localhost').then(
          () => false,
          () => true,
        )
        await new Promise<void>((resolve, reject) => {
          httpServer.once('error', reject)
          httpServer.listen(port, hostname, () => {
            httpServer.off('error', reject)
            resolve()
          })
        })
        if (taken) {
          server.config.logger.warn(
            `Outro programa usa a porta ${port} em outro endereço desta máquina: confira qual abre.`,
          )
        }
        const { base } = server.config
        const origin = (name: string) =>
          `${https ? 'https' : 'http'}://${name}:${port}${base.startsWith('/') ? base : '/'}`
        server.resolvedUrls = serverUrls(origin, hostname)
        if (!isRestart && open) server.openBrowser()
        return server
      }
    },
  }
}
