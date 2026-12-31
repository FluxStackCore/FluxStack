// Build do Vite com as páginas de tests/fixtures/pages, fora de app/client/dist.
// Uso: bun tests/fixtures/build-pages.ts <pasta de saída>
import { join } from 'path'
import { createBuilder } from 'vite'

const out = process.argv[2]
if (!out) throw new Error('informe a pasta de saída')
const into = (name: string) => ({ build: { outDir: join(out, name), emptyOutDir: true } })

const builder = await createBuilder({
  logLevel: 'error',
  // O modo SPA só tem o do navegador.
  environments: {
    client: into('client'),
    ...(process.env.RSC_ENABLED !== 'false' && { ssr: into('ssr'), rsc: into('rsc') }),
  },
})
await builder.buildApp()
