import type { PluginContext, Plugin } from '../../plugins/types'
import { logger } from '@core/utils/logger'

/**
 * STUB — plugin de banco NÃO implementado.
 *
 * Os comandos abaixo existem só como esqueleto da API de CLI de plugins. Antes
 * eles SIMULAVAM migrations/seed com setTimeout e logavam "completed", o que
 * enganava quem rodava. Agora falham explicitamente com "não implementado".
 * Não é registrado em lugar nenhum; implemente com o seu ORM/driver ou remova.
 */
function notImplemented(command: string): never {
  const msg = `database:${command} não implementado — core/server/plugins/database.ts é um stub (nenhuma operação foi executada).`
  logger.error(msg)
  throw new Error(msg)
}

// Database plugin with CLI commands (stub)
export const databasePlugin: Plugin = {
  name: 'database',
  description: 'Database management plugin with CLI commands',
  author: 'FluxStack Team',
  category: 'data',

  setup: (context: PluginContext) => {
    context.logger.warn('Database plugin é um STUB (não implementado) — comandos database:* falham de propósito')
  },

  commands: [
    {
      name: 'migrate',
      description: 'Run database migrations',
      category: 'Database',
      usage: 'flux database:migrate [options]',
      examples: [
        'flux database:migrate                # Run all pending migrations',
        'flux database:migrate --rollback     # Rollback last migration',
        'flux database:migrate --to 001       # Migrate to specific version',
      ],
      options: [
        {
          name: 'rollback',
          short: 'r',
          description: 'Rollback the last migration',
          type: 'boolean',
        },
        {
          name: 'to',
          description: 'Migrate to specific version',
          type: 'string',
        },
        {
          name: 'dry-run',
          description: 'Show what would be migrated without executing',
          type: 'boolean',
        },
      ],
      handler: async () => {
        notImplemented('migrate')
      },
    },
    {
      name: 'seed',
      description: 'Seed the database with initial data',
      category: 'Database',
      usage: 'flux database:seed [seeder]',
      examples: [
        'flux database:seed                   # Run all seeders',
        'flux database:seed users             # Run specific seeder',
      ],
      arguments: [
        {
          name: 'seeder',
          description: 'Specific seeder to run',
          required: false,
          type: 'string',
        },
      ],
      options: [
        {
          name: 'force',
          short: 'f',
          description: 'Force seeding even if data exists',
          type: 'boolean',
        },
      ],
      handler: async () => {
        notImplemented('seed')
      },
    },
    {
      name: 'reset',
      description: 'Reset the database (drop all tables and recreate)',
      category: 'Database',
      usage: 'flux database:reset [options]',
      examples: [
        'flux database:reset                  # Reset and migrate',
        'flux database:reset --seed           # Reset, migrate and seed',
      ],
      options: [
        {
          name: 'seed',
          short: 's',
          description: 'Run seeders after reset',
          type: 'boolean',
        },
        {
          name: 'confirm',
          description: 'Skip confirmation prompt',
          type: 'boolean',
        },
      ],
      handler: async () => {
        notImplemented('reset')
      },
    },
    {
      name: 'status',
      description: 'Show database migration status',
      category: 'Database',
      aliases: ['info'],
      handler: async () => {
        notImplemented('status')
      },
    },
  ],
}

// Utilitários (stubs) — mantidos pela assinatura pública; lançam "não implementado".
export async function runMigration(_version?: string): Promise<void> {
  notImplemented('migrate')
}

export async function rollbackMigration(): Promise<void> {
  notImplemented('migrate --rollback')
}

export async function seedDatabase(_seeder?: string): Promise<void> {
  notImplemented('seed')
}
