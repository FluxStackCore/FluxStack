/** Banco do app. Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/database.md */

import { defineConfig, config } from '../../core/config/define'

export const databaseConfig = defineConfig({
  /** Endereço do Postgres de `@server/db` (projeto criado com `--db postgres`), ou de um banco seu: ver o guia. */
  url: config.string('DATABASE_URL', ''),
  /** Conexões abertas por processo. Some as de todos os servidores: o Postgres aceita 100 por padrão (`max_connections`). */
  poolMax: config.number('DATABASE_POOL_MAX', 10),
  /** Arquivo de `@server/db` (projeto criado com `--db sqlite`). Os testes usam um banco na memória. */
  sqliteFile: config.string('SQLITE_FILE', process.env.NODE_ENV === 'test' ? ':memory:' : 'data/app.sqlite'),
})

export type DatabaseConfig = typeof databaseConfig

export default databaseConfig
