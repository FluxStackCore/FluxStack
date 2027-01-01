/**
 * Abre a porta do Vite sem a prova que ele faz antes. Para saber se a porta está livre, o Vite liga nela um servidor de
 * teste e espera ele fechar; o servidor só fecha quando a última conexão termina. Com uma página aberta, o navegador
 * tenta voltar a cada instante: se a conexão cai nesse servidor, o Vite espera para sempre, e o `bun run dev` não volta.
 */
import type { Plugin } from 'vite'
import { assertPortFree } from '../framework/port'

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
        server.resolvedUrls = {
          local: [`${https ? 'https' : 'http'}://${hostname ?? 'localhost'}:${port}/`],
          network: [],
        }
        if (!isRestart && open) server.openBrowser()
        return server
      }
    },
  }
}
