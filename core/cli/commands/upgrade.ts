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
    if (typeof version !== 'string' || !isVersion(version)) throw new Error('Use a version like 1.25.0')
    if (compareVersions(version, FLUXSTACK_VERSION) < 0)
      throw new Error(`This project is already on ${FLUXSTACK_VERSION}`)
  }
  const flags = Object.entries(options).flatMap(([name, value]) =>
    value === true ? [`--${name}`] : typeof value === 'string' ? [`--${name}`, value] : [],
  )
  return ['x', `create-fluxstack@${version ?? 'latest'}`, 'upgrade', ...flags]
}

export const upgradeCommand: CLICommand = {
  name: 'upgrade',
  description: 'Update this project to a newer FluxStack, in a new branch',
  category: 'Project',
  usage: 'flux upgrade [version] [--dry-run] [--continue]',
  examples: [
    'flux upgrade --dry-run       # Show what would change, write nothing',
    'flux upgrade                 # Update to the latest version',
    'flux upgrade --continue      # After solving the conflicts',
  ],
  arguments: [{ name: 'version', description: 'Target version (default: latest)', required: false, type: 'string' }],
  options: [
    { name: 'dry-run', description: 'Show what would change, write nothing', type: 'boolean' },
    { name: 'continue', description: 'Go on after solving conflicts or an interruption', type: 'boolean' },
    { name: 'from', description: 'Version the project came from, if detected wrong', type: 'string' },
    { name: 'no-checks', description: 'Skip install, types, tests and build at the end', type: 'boolean' },
    { name: 'yes', short: 'y', description: 'Do not ask before applying', type: 'boolean' },
  ],
  handler: async ([version], options) => {
    const { status } = spawnSync(process.execPath, upgradeArgs(version, options), { stdio: 'inherit' })
    if (status !== 0) process.exitCode = 1
  },
}
