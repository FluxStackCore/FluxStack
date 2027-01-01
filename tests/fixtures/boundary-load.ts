// Lê a configuração do Vite, a partir da pasta do terminal, como o `vite build --config <arquivo>`. Pede então ao plugin
// da fronteira um arquivo do servidor, em nome do navegador, e diz se ele recusou.
// Uso: bun boundary-load.ts <vite.config.ts> <arquivo>. Ver tests/integration/build/linked-folder.test.ts.
import { resolveConfig } from 'vite'

const [configFile = '', file = ''] = process.argv.slice(2)

async function load(): Promise<unknown> {
  const { plugins } = await resolveConfig({ configFile, logLevel: 'silent' }, 'build', 'production', 'production')
  const plugin = plugins.find(({ name }) => name === 'fluxstack:boundary')
  const context = {
    environment: { name: 'client' },
    error: (message: string) => {
      throw new Error(message)
    },
  }
  const ask = plugin?.load as (this: object, id: string) => Promise<unknown>
  return ask.call(context, file)
}

console.log(
  await load().then(
    () => 'PASSOU',
    (error: Error) => `RECUSOU ${error.message}`,
  ),
)
process.exit(0)
