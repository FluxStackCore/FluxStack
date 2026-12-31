// Pede ao plugin da fronteira um arquivo do servidor, em nome do navegador, e diz se ele recusou.
// Ver tests/integration/build/linked-folder.test.ts.
import { fluxstackVitePlugins } from '@core/build/vite-plugins'

const plugin = (fluxstackVitePlugins() as { name?: string; load?: unknown }[]).find(
  (item) => item && item.name === 'fluxstack:boundary',
)
const load = plugin?.load as (this: object, id: string) => Promise<unknown>
const context = {
  environment: { name: 'client' },
  error: (message: string) => {
    throw new Error(message)
  },
}
console.log(
  await load.call(context, process.argv[2] ?? '').then(
    () => 'PASSOU',
    (error: Error) => `RECUSOU ${error.message}`,
  ),
)
