// As mesmas rotas no framework e no Elysia sozinho, para tests/integration/framework/stream-errors.test.ts.
// No Bun de verdade: o Elysia entrega textos ao stream, o que o Node não aceita.
import { Elysia, sse, t } from 'elysia'
import { FluxStackFramework } from '@core/framework/server'
import { after } from '@core/server/after'
import { onError } from '@core/server/monitoring'

const seen: string[] = []
const pause = () => Bun.sleep(20)

async function* half() {
  yield 'um\n'
  await pause()
  yield { n: 2 }
  await pause()
  throw new Error('quebrou no meio')
}

const routes = () =>
  new Elysia()
    .get('/visto', () => seen.splice(0))
    .get('/gerador', () => half())
    .get('/funcao', async function* () {
      yield* half()
    })
    .get('/sincrono', function* () {
      yield 'um\n'
      throw new Error('quebrou no meio')
    })
    .get('/stream', () => {
      let sent = false
      return new ReadableStream({
        async pull(controller) {
          await pause()
          if (sent) throw new Error('quebrou no meio')
          sent = true
          controller.enqueue('um\n')
        },
      })
    })
    .get('/antes', async function* () {
      await pause()
      if (seen) throw new Error('quebrou antes')
      yield 'nunca'
    })
    .get('/texto', async function* ({ set }) {
      set.status = 201
      set.headers['x-meu'] = 'sim'
      yield 'olá '
      await pause()
      yield 'mundo'
    })
    .get('/cookies', async function* ({ cookie: { a, b } }) {
      a?.set({ value: '1', httpOnly: true })
      b?.set({ value: '2' })
      yield 'um'
    })
    .get('/objetos', async function* () {
      yield { n: 1 }
      yield [2, 3]
      yield 4
    })
    .get('/binario', async function* () {
      yield new Uint8Array([0, 255, 1])
      yield new Uint8Array([2, 128])
    })
    .get('/sse', async function* () {
      yield sse({ event: 'oi', data: { n: 1 } })
      yield sse('dois\nlinhas')
    })
    .get('/sse-no-gerador', () => sse(half2()))
    .get('/cabecalho-sse', async function* ({ set }) {
      set.headers['content-type'] = 'text/event-stream'
      yield 'um'
    })
    .get('/stream-certo', () => new Response('abc').body)
    .get('/vazio', async function* () {})
    // O que o schema não declara não sai, também em pedaços.
    .get(
      '/schema',
      async function* () {
        yield { nome: 'Ana', senha: 'segredo-123' } as { nome: string }
        yield { nome: 'Bia', senha: 'segredo-123' } as { nome: string }
      },
      { response: t.Object({ nome: t.String() }) },
    )
    .get('/longa', async function* ({ request }) {
      try {
        for (;;) {
          yield 'x'
          await pause()
          request.signal.throwIfAborted()
        }
      } finally {
        seen.push('parou')
      }
    })
    .get('/com-after', async function* () {
      after(() => void seen.push('depois'))
      yield 'um'
      await Bun.sleep(150)
      yield seen.length > 0 ? 'depois' : 'ainda não'
    })

async function* half2() {
  yield { n: 1 }
  yield 'dois'
}

onError((error, { source, name, requestId }) => {
  seen.push(`${source} ${name} ${requestId?.length} ${(error as Error).message}`)
})
const framework = new FluxStackFramework()
framework.routes(routes())
const ours = framework.getApp().listen({ port: 0, hostname: '127.0.0.1' })
// Com um header, como no framework: sem nenhum, o Elysia monta a resposta por outro caminho.
const alone = new Elysia().onRequest(({ set }) => void (set.headers['x-content-type-options'] = 'nosniff'))
const plain = alone.use(routes()).listen({ port: 0, hostname: '127.0.0.1' })
console.log(`PRONTO ${ours.server?.port} ${plain.server?.port}`)
