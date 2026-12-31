import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'

// No Bun, que é onde o servidor roda: o `connect` dele tenta um endereço só de `localhost`, e o do Node, todos.
const script = `
  const { assertPortFree } = await import(${JSON.stringify(resolve('core/framework/port.ts'))})
  const [host] = process.argv.slice(-1)
  const server = Bun.listen({ hostname: host, port: 0, socket: { data() {} } })
  const check = () => assertPortFree(server.port, 'localhost').then(() => 'livre', (error) => error.message.split(':')[0])
  const before = await check()
  server.stop(true)
  console.log(before, await check())
  process.exit()`

// Em qual dos dois endereços de `localhost` o servidor abre muda de uma máquina para outra.
it.each(['127.0.0.1', '::1'])(
  'localhost: acha o servidor que está só em %s',
  (host) => {
    const output = execFileSync('bun', ['-e', script, '--', host], { encoding: 'utf-8', timeout: 20_000 })
    expect(output.trim()).toBe('EADDRINUSE livre')
  },
  30_000,
)
