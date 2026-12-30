/**
 * Database Configuration
 * Optional database settings for backward compatibility
 */

import { defineConfig, config } from '../../core/config/define'

export const databaseConfig = defineConfig({
  url: config.string('DATABASE_URL', ''),
  provider: config.enum('DATABASE_PROVIDER', ['postgres', 'mysql', 'sqlite', 'mssql', 'mongodb'] as const, 'postgres'),
  /** Arquivo de `@server/db` (projeto criado com `--db sqlite`). Os testes usam um banco na memória. */
  sqliteFile: config.string('SQLITE_FILE', process.env.NODE_ENV === 'test' ? ':memory:' : 'data/app.sqlite'),
  connectionTimeout: config.number('DATABASE_CONNECTION_TIMEOUT', 5000),
  ssl: config.boolean('DATABASE_SSL', false),
})

export type DatabaseConfig = typeof databaseConfig

export default databaseConfig
