// Roda o comando de build do Vite, o mesmo do `bun run build`, com uma configuração que só diz quem a carregou.
// Ver tests/integration/build/vite-runtime.test.ts.
import { join } from 'node:path'
import { viteBuildCommand } from '@core/build/bundler'

const child = Bun.spawn({
  cmd: viteBuildCommand(join(import.meta.dirname, 'vite-runtime.config.ts')),
  stdout: 'inherit',
  stderr: 'inherit',
})
process.exit(await child.exited)
