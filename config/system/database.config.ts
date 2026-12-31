/** Banco do app. Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/database.md */

import { defineConfig, config } from '../../core/config/define'

export const databaseConfig = defineConfig({
  /** Endereço de um banco seu (Postgres, MySQL). O framework não o abre: ver o guia. */
  url: config.string('DATABASE_URL', ''),
  /** Arquivo de `@server/db` (projeto criado com `--db sqlite`). Os testes usam um banco na memória. */
  sqliteFile: config.string('SQLITE_FILE', process.env.NODE_ENV === 'test' ? ':memory:' : 'data/app.sqlite'),
})

export type DatabaseConfig = typeof databaseConfig

export default databaseConfig
