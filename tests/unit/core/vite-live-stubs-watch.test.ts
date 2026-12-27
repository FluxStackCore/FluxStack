// @vitest-environment node
// Os stubs dos Live Components são gravados dentro da raiz do Vite, na primeira vez que
// uma página os importa. Se o Vite os vigia, isso conta como edição: ele recarrega o
// React do SSR no meio das requisições, e as páginas que abriam juntas respondem 500.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { createServer } from 'vite'
import { liveStripPlugin } from '@fluxstack/live/build'

it('gravar o stub de um Live Component não conta como edição do projeto', async () => {
  const project = mkdtempSync(join(tmpdir(), 'live-stubs-'))
  const root = join(project, 'app', 'client')
  const component = join(project, 'app', 'server', 'live', 'LiveX.ts')
  mkdirSync(join(root, 'src'), { recursive: true })
  mkdirSync(join(project, 'app', 'server', 'live'), { recursive: true })
  writeFileSync(
    component,
    `export class LiveX {\n  static componentName = 'LiveX'\n  static defaultState = { n: 0 }\n}\n`,
  )
  writeFileSync(join(root, 'src', 'main.ts'), `import { LiveX } from '@server/live/LiveX'\nconsole.log(LiveX)\n`)

  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [liveStripPlugin({ serverDir: 'app/server/live/LiveX.ts' })],
    server: { middlewareMode: true, ws: false, watch: { ignored: ['**/do-app/**'] } },
    optimizeDeps: { noDiscovery: true },
  })
  onTestFinished(async () => {
    await server.close()
    rmSync(project, { recursive: true, force: true })
  })

  const changed: string[] = []
  server.watcher.on('all', (_event, file) => changed.push(file.replaceAll('\\', '/')))
  await new Promise<void>((done) => {
    server.watcher.once('ready', done)
    setTimeout(done, 1000)
  })

  const code = (await server.transformRequest('/src/main.ts'))?.code
  expect(code).toContain('.live-stubs/LiveX.js')

  // Um arquivo do app gravado DEPOIS do stub: quando ele chega, o do stub já teria chegado.
  writeFileSync(join(root, 'src', 'editado.ts'), 'export {}\n')
  await vi.waitFor(() => expect(changed.some((file) => file.endsWith('src/editado.ts'))).toBe(true), 5000)
  expect(changed.filter((file) => file.includes('.live-stubs'))).toEqual([])
})
