// Liga e religa o Vite, no Bun, enquanto outro processo bate na porta dele como as abas abertas fazem. Diz se ficou preso.
// Uso: bun vite-listen.ts <pasta vazia> <porta>. Ver tests/unit/core/dev/vite-listen.test.ts.
import { connect } from 'net'
import { createServer } from 'vite'
import { viteListenPlugin } from '../../core/dev/vite-listen'

const [root = '', port = '', role] = process.argv.slice(2)

if (role === 'abas') {
  // Cada conexão fica aberta, como a do navegador.
  const open = new Set<unknown>()
  setInterval(() => {
    for (const host of ['127.0.0.1', '::1']) open.add(connect(Number(port), host).on('error', () => {}))
  }, 1)
} else {
  const tabs = Bun.spawn([process.execPath, import.meta.path, root, port, 'abas'], {
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  await Bun.sleep(500)
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    server: { port: Number(port), host: 'localhost', strictPort: true },
    plugins: [viteListenPlugin()],
  })
  const stuck = Bun.sleep(8000).then(() => 'PRESO')
  const turns = async () => {
    await server.listen()
    await server.restart()
    return `LIGOU ${server.resolvedUrls?.local.join()}`
  }
  console.log(await Promise.race([turns().catch(String), stuck]))
  tabs.kill()
  process.exit(0)
}
