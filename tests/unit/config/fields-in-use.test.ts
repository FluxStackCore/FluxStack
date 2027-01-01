import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { config } from '@config'

/**
 * Como cada parte da configuração aparece no código que a usa. Uma parte nova precisa entrar aqui: opção que ninguém
 * lê parece ligada, e quem a define acha que funcionou.
 */
const READ_AS: Record<string, string[]> = {
  app: ['appConfig', 'cfg.app', 'config.app'],
  'server.server': ['serverConfig.server', 'cfg.server'],
  'server.cors': ['serverConfig.cors', 'cors'],
  'client.vite': ['clientConfig.vite'],
  'client.build': ['clientConfig.build'],
  'build.build': ['buildConfig.build', 'config.build', 'buildCfg'],
  'build.optimization': ['optimization'],
  // core/utils/logger/config.ts só copia os campos para LOGGER_CONFIG.
  logger: ['LOGGER_CONFIG'],
  plugins: ['pluginsConfig', 'pcfg', 'settings'],
  monitoring: ['monitoringConfig'],
  jobs: ['options', 'config', 'settings'],
  database: ['databaseConfig'],
  'auth.defaults': ['authConfig.defaults'],
  'auth.accounts': ['authConfig.accounts'],
  'auth.passwords': ['authConfig.passwords'],
  'auth.rateLimit': ['authConfig.rateLimit'],
  'auth.token': ['authConfig.token'],
  'auth.sessions': ['authConfig.sessions'],
  session: ['sessionConfig'],
  cache: ['cacheConfig'],
  csrf: ['csrfConfig'],
  security: ['securityConfig'],
}

/** Sem uso ainda, com o motivo. A lista só diminui: um campo que passou a ser usado tem de sair daqui. */
const NOT_YET: Record<string, string> = {}

const NESTED = ['server', 'client', 'build', 'auth']

const sources = ['core', 'app']
  .flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: 'utf-8' })
      .filter((file) => /\.tsx?$/.test(file))
      .map((file) => join(dir, file)),
  )
  // Onde os campos são declarados e repassados de uma parte para outra: não é uso.
  .filter((file) => !file.replaceAll('\\', '/').startsWith('core/config/system/'))
  // O gerenciador de plugins, que recebe `pluginsConfig` como `settings`.
  .concat('vite.config.ts', 'node_modules/@fluxstack/plugin-kit/dist/index.js')
  .map((file) => readFileSync(file, 'utf-8'))
  .join('\n')

function isRead(part: string, field: string): boolean {
  const owners = (READ_AS[part] ?? []).map((name) => name.replaceAll('.', '\\??\\.')).join('|')
  if (!owners) return false
  const direct = new RegExp(`\\b(?:${owners})\\??\\.${field}\\b`)
  const unpacked = new RegExp(`\\{[^{}]*\\b${field}\\b[^{}]*\\}\\s*=\\s*(?:${owners})\\b`)
  return direct.test(sources) || unpacked.test(sources)
}

it('todo campo de config/system é lido por alguém', () => {
  const parts = Object.entries(config).flatMap(([name, value]): [string, object][] =>
    NESTED.includes(name)
      ? Object.entries(value).map(([section, fields]) => [`${name}.${section}`, fields])
      : [[name, value]],
  )
  const unread = parts.flatMap(([part, fields]) =>
    Object.keys(fields)
      .filter((field) => !isRead(part, field))
      .map((field) => `${part}.${field}`),
  )
  expect(unread.sort()).toEqual(Object.keys(NOT_YET).sort())
})
