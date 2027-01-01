/**
 * Os pacotes de `dist/package.json` que não estão instalados. Com só a pasta `dist/` no servidor e sem `bun install`, o Bun
 * baixa cada um na hora em que é importado, e nem sempre acha as dependências dele: o site liga, e algumas páginas
 * respondem 500.
 */
import { existsSync, readFileSync } from 'fs'
import { dirname, join } from 'path'
import { serverLog } from '../utils/server-log'
import { ready } from './ready'

function isInstalled(name: string, from: string): boolean {
  if (existsSync(join(from, 'node_modules', name, 'package.json'))) return true
  const parent = dirname(from)
  return parent !== from && isInstalled(name, parent)
}

/** @param dir a pasta do servidor pronto; sem o package.json que o build escreve nela, não há o que conferir */
export function missingPackages(dir: string): string[] {
  const manifest = join(dir, 'package.json')
  if (!existsSync(manifest)) return []
  const { dependencies = {} } = JSON.parse(readFileSync(manifest, 'utf-8')) as { dependencies?: Record<string, string> }
  return Object.keys(dependencies).filter((name) => !isInstalled(name, dir))
}

/** Em produção, ao ligar: diz no log o que falta e como instalar, e `/api/ready` passa a responder que não está pronto. */
export function checkPackages(dir = dirname(Bun.main)): void {
  const missing = missingPackages(dir)
  if (missing.length === 0) return
  const problem = `faltam pacotes do servidor: ${missing.join(', ')}. Rode \`bun install --production\` em ${dir}`
  serverLog.error(`Algumas páginas podem responder 500: ${problem} e ligue de novo.`)
  ready.check('pacotes', () => {
    throw new Error(problem)
  })
}
