// Servidor mínimo do framework, ligado de verdade por tests/unit/core/process-lifecycle.test.ts.
import { Elysia } from 'elysia'
import { FluxStackFramework } from '@core/server'
import { ready } from '@core/server/ready'

const framework = new FluxStackFramework()
framework.use({
  name: 'observador',
  // Como as páginas e os arquivos do build: só GET, respondido antes das rotas.
  onBeforeRoute: async (context) => {
    if (context.method !== 'GET') return
    if (context.path === '/pagina') context.response = new Response('<p>olá</p>')
    else if (context.path === '/aos-poucos') {
      context.response = new Response(new ReadableStream({ cancel: () => console.log('ENVIO CANCELADO') }))
    } else return
    context.handled = true
  },
  onBeforeServerStop: async () => void console.log(`PRONTO AO DESLIGAR: ${(await ready.report()).ready}`),
  onServerStop: async () => void console.log('PLUGIN PAROU'),
})
if (process.env.PLUGIN_QUEBRA) {
  framework.use({
    name: 'quebrado',
    onBeforeServerStop: async () => {
      throw new Error('plugin-quebrado')
    },
  })
}
framework.routes(
  new Elysia({ prefix: '/api' })
    .get('/ok', () => 'vivo')
    .get('/rejeita', () => {
      void Promise.reject(new Error('promessa-solta'))
      return 'ok'
    })
    .get('/rejeita-objeto', () => {
      void Promise.reject({ code: 'PGRST116', message: 'linha ausente' })
      return 'ok'
    })
    .get('/erro', () => {
      throw new Error('pedido falhou', { cause: new Error('banco caiu') })
    })
    .get('/lanca', () => {
      setTimeout(() => {
        throw new Error('timer-solto')
      }, 10)
      return 'ok'
    })
    .get('/lento', async () => {
      await Bun.sleep(700)
      return 'terminou'
    })
    .get('/eterno', async () => {
      await Bun.sleep(60_000)
      return 'nunca'
    })
    .get('/para', () => {
      // No Windows não há SIGTERM entre processos: o próprio servidor o emite.
      setTimeout(() => process.emit('SIGTERM'), 100)
      return 'parando'
    })
    .post('/corpo', ({ body }) => String((body as { texto: string }).texto.length)),
)
await framework.listen()
console.log('PRONTO')
