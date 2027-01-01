/** `flux start`: roda o build. Sai daqui sem carregar o resto da linha de comando: é o processo do servidor. */
import { existsSync } from 'fs'
import { join, resolve } from 'path'
import { pathToFileURL } from 'url'
import type { CLICommand } from '../command-registry'

export async function startProduction(): Promise<void> {
  process.env.NODE_ENV = 'production'
  const { buildConfig } = await import('../../config/system/build.config')
  const entry = join(buildConfig.build.outDir, 'index.js')
  if (!existsSync(entry)) {
    console.error(`Não há build: falta ${entry}. Rode \`bun run build\` antes de \`bun run start\`.`)
    process.exit(1)
  }
  await import(pathToFileURL(resolve(entry)).href)
}

export const startCommand: CLICommand = {
  name: 'start',
  description: 'Roda o build de produção',
  category: 'Build',
  usage: 'flux start',
  examples: ['flux start                  # Roda o que o `flux build` montou; a porta vem de PORT'],
  handler: startProduction,
}
