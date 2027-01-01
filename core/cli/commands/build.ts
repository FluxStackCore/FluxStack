/**
 * FluxStack CLI - Build Command
 * Build the application for production
 */

import { existsSync } from 'fs'
import type { CLICommand } from '../command-registry'
import { FluxStackBuilder } from '../../build/index'
import { buildConfig, fluxStackConfig } from '../../config/system/index'
import { buildLogger } from '../../utils/build-logger'
import { importFromProject, projectRoot } from '../../utils/project'
import { securityCheckEnabled, startSecurityCheck } from '../security-notice'

const PROJECT_CONFIG = 'config/index.ts'

/**
 * Lê a configuração do projeto antes de montar: o framework não a importa, e um valor errado só apareceria ao gerar as
 * páginas ou, no SPA, com o servidor pronto já publicado. Devolve o erro para mostrar, ou null.
 */
async function projectConfigError(): Promise<string | null> {
  if (!existsSync(PROJECT_CONFIG)) return null
  try {
    await importFromProject(PROJECT_CONFIG)
    return null
  } catch (error) {
    const { startErrorText } = await import('../../dev/boot-error')
    const text = startErrorText(error, 'O build não começou', projectRoot())
    return text.replace('.env e ligue de novo', '.env e rode o build de novo')
  }
}

export const buildCommand: CLICommand = {
  name: 'build',
  description: 'Monta o build de produção',
  category: 'Build',
  usage: 'flux build [opções]',
  examples: [
    'flux build                  # Monta o frontend e o backend',
    'flux build --frontend-only  # Só o frontend',
    'flux build --backend-only   # Só o backend',
    'flux build --skip-type-check # Build completo, mesmo com erros de tipo',
  ],
  options: [
    {
      name: 'frontend-only',
      description: 'Monta só o frontend',
      type: 'boolean',
    },
    {
      name: 'backend-only',
      description: 'Monta só o backend',
      type: 'boolean',
    },
    {
      name: 'skip-type-check',
      description: 'Não confere os tipos (o mesmo que BUILD_TYPE_CHECK=false)',
      type: 'boolean',
    },
  ],
  handler: async (_args, options) => {
    // Hooks de build de plugins não rodam aqui: os plugins só são registrados em app/server/index.ts,
    // e importá-lo inicia o servidor. Ver "Build Hooks" em
    // https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/core/build-system.md
    const configError = await projectConfigError()
    if (configError) {
      console.error(configError)
      process.exitCode = 1
      return
    }

    const security = startSecurityCheck({ enabled: securityCheckEnabled(buildConfig.build.securityCheck) })
    const builder = new FluxStackBuilder(fluxStackConfig)

    const result = options['frontend-only']
      ? await builder.buildClient()
      : options['backend-only']
        ? await builder.buildServer()
        : await builder.build(options['skip-type-check'] ? { typeCheck: false } : {})
    // Sem isto, um build quebrado sai com código 0 e o Docker/CI segue em frente.
    if (!result.success) process.exitCode = 1
    const notice = security.finish()
    if (notice) buildLogger.warn(notice)
  },
}
