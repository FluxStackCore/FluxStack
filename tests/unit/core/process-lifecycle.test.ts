// O processo de verdade, no Bun: erro solto não derruba, e o desligamento espera quem está no meio.
import { spawn, type ChildProcess } from 'child_process'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { freePort } from '../../fixtures/free-port'

const ROOT = join(__dirname, '../../..')
let child: ChildProcess | undefined
let output = ''
let port = 0

async function start(env: Record<string, string> = {}) {
  port = await freePort()
  output = ''
  const server = spawn('bun', ['tests/fixtures/lifecycle-server.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      HOST: '127.0.0.1',
      SHOW_SERVER_BANNER: 'false',
      ...env,
    },
  })
  child = server
  const exited = new Promise<number | null>((resolve) => server.once('exit', (code) => resolve(code)))
  await new Promise<void>((resolve, reject) => {
    const listen = (chunk: Buffer) => {
      output += chunk
      if (output.includes('PRONTO')) resolve()
    }
    server.stdout.on('data', listen)
    server.stderr.on('data', listen)
    void exited.then((code) => reject(new Error(`saiu com ${code}: ${output}`)))
  })
  return { exited }
}
const get = (path: string) => fetch(`http://127.0.0.1:${port}/api${path}`)

afterEach(() => void child?.kill())

describe('erros que ninguém tratou', () => {
  it('promessa rejeitada: fica no registro, com a pilha, e o servidor continua', async () => {
    await start()
    expect(await (await get('/rejeita')).text()).toBe('ok')
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(await (await get('/ok')).text()).toBe('vivo')
    expect(output).toContain('promessa-solta')
    expect(output).toContain('lifecycle-server.ts')
  }, 60_000)

  it('o log diz o motivo, também de um objeto e da causa', async () => {
    await start()
    await get('/rejeita-objeto')
    await get('/erro')
    await new Promise((resolve) => setTimeout(resolve, 300))
    for (const text of ['PGRST116', 'linha ausente', 'pedido falhou', 'banco caiu']) expect(output).toContain(text)
  }, 60_000)

  it('exceção fora de um pedido: registra, desliga em ordem e sai com 1, para o supervisor religar', async () => {
    const { exited } = await start()
    await get('/lanca')
    expect(await exited).toBe(1)
    expect(output).toContain('timer-solto')
    expect(output).toContain('PLUGIN PAROU')
  }, 60_000)
})

describe('desligamento (SIGTERM)', () => {
  it('termina os pedidos em andamento, avisa os plugins e sai com 0', async () => {
    const { exited } = await start()
    const slow = get('/lento')
    await get('/para')
    expect(await (await slow).text()).toBe('terminou')
    expect(await exited).toBe(0)
    expect(output).toContain('PRONTO AO DESLIGAR: false')
    expect(output).toContain('PLUGIN PAROU')
  }, 60_000)

  it('um plugin que quebra não corta os pedidos nem os outros plugins', async () => {
    const { exited } = await start({ PLUGIN_QUEBRA: '1' })
    const slow = get('/lento')
    await get('/para')
    expect(await (await slow).text()).toBe('terminou')
    expect(await exited).toBe(0)
    expect(output).toContain('plugin-quebrado')
    expect(output).toContain('PLUGIN PAROU')
  }, 60_000)

  it('não espera para sempre', async () => {
    const { exited } = await start({ SHUTDOWN_TIMEOUT_MS: '500' })
    const forever = get('/eterno').catch(() => 'cortado')
    await get('/para')
    expect(await exited).toBe(0)
    expect(await forever).toBe('cortado')
  }, 60_000)
})

it('porta ocupada: o segundo servidor sai com erro, em vez de dividir a porta com o primeiro', async () => {
  await start()
  const first = child
  // --watch, como no `bun run dev`: um erro comum deixaria o processo vivo, esperando um arquivo mudar.
  const second = spawn('bun', ['--watch', 'tests/fixtures/lifecycle-server.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      HOST: '127.0.0.1',
      SHOW_SERVER_BANNER: 'false',
    },
  })
  let text = ''
  second.stdout.on('data', (chunk) => (text += chunk))
  second.stderr.on('data', (chunk) => (text += chunk))
  const code = await Promise.race([
    new Promise((resolve) => second.once('exit', resolve)),
    new Promise((resolve) => setTimeout(() => resolve('continua no ar'), 15_000)),
  ])
  second.kill()
  child = first
  expect(code).toBe(1)
  expect(text).toContain(`${port}`)
  expect(text).toContain('EADDRINUSE')
}, 60_000)

it('SERVER_IDLE_TIMEOUT: quanto uma resposta pode ficar sem enviar nada', async () => {
  await start({ SERVER_IDLE_TIMEOUT: '1' })
  const started = Date.now()
  await expect(get('/eterno')).rejects.toThrow()
  expect(Date.now() - started).toBeLessThan(15_000)
}, 40_000)

it('corpo maior que o limite é recusado antes de chegar à rota', async () => {
  await start({ MAX_REQUEST_BODY_BYTES: '2000' })
  const send = (size: number) =>
    fetch(`http://127.0.0.1:${port}/api/corpo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: 'x'.repeat(size) }),
    }).then(
      (response) => response.status,
      () => 413,
    )
  expect(await send(100)).toBe(200)
  expect(await send(5000)).toBe(413)
}, 60_000)

it('HEAD diz o tamanho que o GET teria, e nenhum quando não se sabe', async () => {
  await start()
  const head = async (path: string) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'HEAD' })
    return [response.status, response.headers.get('content-length'), response.headers.get('x-content-type-options')]
  }
  expect(await head('/pagina')).toEqual([200, '11', 'nosniff'])
  expect(await head('/aos-poucos')).toEqual([200, null, 'nosniff'])
  expect((await head('/api/nada'))[0]).toBe(404)
  await vi.waitFor(() => expect(output).toContain('ENVIO CANCELADO'))
}, 60_000)
