// Microbenchmark em processo: custo do pipeline por requisição, sem rede.
import { FluxStackFramework } from '@core/server'
import { appInstance } from '@server/app'
import { setRequestLogSink } from '@core/utils/logger/request-writer'
setRequestLogSink(() => {}) // descarta as linhas: mede CPU, não o terminal
const fw = new FluxStackFramework()
fw.routes(appInstance)
await fw.start()
const app = fw.getApp()
const reqs = {
  health: () => new Request('http://localhost/api/health'),
  users: () => new Request('http://localhost/api/users'),
  post: () =>
    new Request('http://localhost/api/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"name":"B","email":"b@b.com"}',
    }),
}
for (const [name, make] of Object.entries(reqs)) {
  for (let i = 0; i < 2000; i++) await app.handle(make())
  const n = 20000
  const t = performance.now()
  for (let i = 0; i < n; i++) await app.handle(make())
  console.log(
    `${process.env.ENABLE_REQUEST_LOGGING === 'false' ? 'sem-log' : 'com-log'} ${name.padEnd(7)} ${(((performance.now() - t) / n) * 1000).toFixed(1)} µs/req`,
  )
}
process.exit(0)
