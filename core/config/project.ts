/**
 * Escolhas feitas ao criar o projeto, guardadas em `"fluxstack"` no package.json dele. Valem para quem clona, para o
 * CI e para a imagem, que não têm o `.env`; uma variável do `.env`, quando existe, tem preferência.
 */
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'

export function projectChoice(name: string, root = process.cwd()): unknown {
  const file = join(root, 'package.json')
  if (!existsSync(file)) return undefined
  try {
    const { fluxstack } = JSON.parse(readFileSync(file, 'utf-8')) as { fluxstack?: unknown }
    return typeof fluxstack === 'object' && fluxstack !== null
      ? (fluxstack as Record<string, unknown>)[name]
      : undefined
  } catch {
    return undefined
  }
}
