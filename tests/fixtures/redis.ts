import { createConnection } from 'net'

/** O Redis dos testes: `REDIS_TEST_URL`, ou o mesmo do fluxstack-live (`docker run -d -p 16379:6379 redis:7-alpine`). */
export const REDIS_URL = process.env.REDIS_TEST_URL ?? 'redis://127.0.0.1:16379'

const answers = (): Promise<boolean> =>
  new Promise((resolve) => {
    const { hostname, port } = new URL(REDIS_URL)
    const socket = createConnection({ host: hostname, port: Number(port), timeout: 1000 })
    const end = (ok: boolean) => {
      socket.destroy()
      resolve(ok)
    }
    socket.once('connect', () => end(true))
    socket.once('error', () => end(false))
    socket.once('timeout', () => end(false))
  })

/** Sem Redis nesta máquina, os testes que precisam dele são pulados. Com `REDIS_TEST_URL` escrito, falham. */
export const hasRedis = process.env.REDIS_TEST_URL !== undefined || (await answers())
