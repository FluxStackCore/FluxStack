/**
 * FluxStack CLI - Upgrade Command
 *
 * Só chama `create-fluxstack@<versão> upgrade`: quem sabe levar um projeto até uma versão é ela, não a cópia antiga
 * que está aqui.
 */

import { spawnSync } from 'child_process'
import type { CLICommand } from '../command-registry'
import { compareVersions, isVersion } from '@core/templates/upgrade-notes'
import { FLUXSTACK_VERSION } from '@core/utils/version'

/** Argumentos do `bun`. Uma versão anterior não teria o comando, e criaria um projeto chamado "upgrade". */
export function upgradeArgs(version: unknown, options: Record<string, unknown>): string[] {
  if (version !== undefined) {
    if (typeof version !== 'string' || !isVersion(version)) throw new Error('Informe a versão assim: 1.26.0')
    if (compareVersions(version, FLUXSTACK_VERSION) < 0) throw new Error(`Este projeto já está na ${FLUXSTACK_VERSION}`)
  }
  const flags = Object.entries(options).flatMap(([name, value]) =>
    value === true ? [`--${name}`] : typeof value === 'string' ? [`--${name}`, value] : [],
  )
  return ['x', `create-fluxstack@${version ?? 'latest'}`, 'upgrade', ...flags]
}

export const upgradeCommand: CLICommand = {
  name: 'upgrade',
  description: 'Atualiza este projeto para um FluxStack mais novo, num branch novo',
  category: 'Projeto',
  usage: 'flux upgrade [versão] [--dry-run] [--continue]',
  examples: [
    'flux upgrade --dry-run       # Mostra o que mudaria, sem gravar nada',
    'flux upgrade                 # Atualiza para a versão mais nova',
    'flux upgrade --continue      # Depois de resolver os conflitos',
  ],
  arguments: [
    { name: 'version', description: 'Versão de destino (padrão: a mais nova)', required: false, type: 'string' },
  ],
  options: [
    { name: 'dry-run', description: 'Mostra o que mudaria, sem gravar nada', type: 'boolean' },
    {
      name: 'continue',
      description: 'Continua depois de resolver os conflitos ou de uma interrupção',
      type: 'boolean',
    },
    { name: 'from', description: 'Versão de onde o projeto saiu, se a detectada estiver errada', type: 'string' },
    { name: 'no-checks', description: 'Não roda a instalação, os tipos, os testes e o build no fim', type: 'boolean' },
    { name: 'yes', short: 'y', description: 'Não pergunta antes de aplicar', type: 'boolean' },
  ],
  handler: async ([version], options) => {
    const { status } = spawnSync(process.execPath, upgradeArgs(version, options), { stdio: 'inherit' })
    if (status !== 0) process.exitCode = 1
  },
}
