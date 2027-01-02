// Um servidor de produção em que um plugin diz onde atender. Conta no terminal o que aconteceu, para listen-on.test.ts.
import { networkInterfaces } from 'node:os'
import { Elysia } from 'elysia'
import { FluxStackFramework } from '@core/framework/server'
import type { Plugin } from '@core/plugins/types'
import type { ListenOn } from '@core/framework/listen-on'
import { serverConfig } from '@core/config/system/index'

const wish = process.env.DESEJO ? JSON.parse(process.env.DESEJO) : undefined
let listening: ReturnType<ListenOn> | undefined
const plugin: Plugin = {
  name: 'quem-escolhe',
  setup(context) {
    if (wish) listening = (context as unknown as { listenOn: ListenOn }).listenOn(wish)
  },
}
const app = new FluxStackFramework().use(plugin).routes(new Elysia().get('/oi', () => 'oi'))
await app.listen()
const port = app.getApp().server?.port
const lan = Object.values(networkInterfaces())
  .flat()
  .find((one) => one?.family === 'IPv4' && !one.internal)?.address
const reach = (host: string) =>
  fetch(`http://${host}:${port}/oi`, { signal: AbortSignal.timeout(2000) }).then(
    (r) => r.text(),
    () => 'não',
  )
console.log(
  `DIZ ${JSON.stringify({
    port,
    config: serverConfig.server.port,
    context: (app.getContext().config as { server: { port: number } }).server.port,
    told: await listening,
    self: await reach('127.0.0.1'),
    lan: lan ? await reach(lan) : null,
  })}`,
)
process.exit(0)
