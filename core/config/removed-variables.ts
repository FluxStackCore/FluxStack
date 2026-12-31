/** Aviso para quem ainda define uma variável que o FluxStack deixou de ler: sem ele, a pessoa acha que ela funciona. */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'

/** Versão em que saíram → nomes. Só entra o que saiu de vez: `DATABASE_URL` é lida pelo `--db postgres`. */
const REMOVED: Record<string, string[]> = {
  '1.26.0': [
    'API_PREFIX',
    'APP_DESCRIPTION',
    'APP_SESSION_SECRET',
    'BUILD_MINIFY',
    'BUILD_OPTIMIZE_IMAGES',
    'BUILD_REMOVE_UNUSED_CSS',
    'BUILD_SPLIT_CHUNKS',
    'BUILD_TREESHAKE',
    'DATABASE_CONNECTION_TIMEOUT',
    'DATABASE_PROVIDER',
    'DATABASE_SSL',
    'FLUXSTACK_PLUGINS_DISABLED',
    'FLUXSTACK_PLUGINS_ENABLED',
    'JWT_AUDIENCE',
    'JWT_EXPIRES_IN',
    'JWT_ISSUER',
    'JWT_SECRET',
    'LOGGER_PLUGIN_ENABLED',
    'LOG_STACK_TRACE',
    'LOG_TRANSPORTS',
    'MAIL_FROM_ADDRESS',
    'MAIL_HOST',
    'MAIL_PASSWORD',
    'MAIL_PORT',
    'MAIL_SECURE',
    'MAIL_USERNAME',
    'REDIS_ENABLED',
    'REDIS_URL',
    'STORAGE_DRIVER',
    'STORAGE_LOCAL_DIR',
    'STORAGE_S3_BUCKET',
    'STORAGE_S3_ENDPOINT',
    'STORAGE_S3_REGION',
  ],
}

/** Lidas por um plugin que deixou de vir instalado: só sobram sem uso em quem não o instalou de volta. */
const OF_PLUGIN = [
  {
    version: '1.24.0',
    // Sem o escopo: escrito por inteiro, pareceria que o core usa o plugin
    plugin: 'plugin-crypto-auth',
    names: [
      'CRYPTO_AUTH_ADMIN_KEYS',
      'CRYPTO_AUTH_ENABLED',
      'CRYPTO_AUTH_ENABLE_METRICS',
      'CRYPTO_AUTH_MAX_TIME_DRIFT',
    ],
  },
]

function installed(root: string, plugin: string): boolean {
  const file = join(root, 'package.json')
  if (!existsSync(file)) return false
  const { dependencies, devDependencies } = JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>
  return [dependencies, devDependencies].some((list) => typeof list === 'object' && list !== null && plugin in list)
}

/** Onde o projeto leria uma variável sua. */
const PROJECT_DIRS = ['config', 'app', 'plugins']

function projectSource(root: string): string {
  return PROJECT_DIRS.map((dir) => join(root, dir))
    .filter((dir) => existsSync(dir))
    .flatMap((dir) =>
      readdirSync(dir, { recursive: true, encoding: 'utf-8' })
        .filter((file) => /\.[jt]sx?$/.test(file) && !/(?:^|[\\/])(?:node_modules|dist)[\\/]/.test(file))
        .map((file) => readFileSync(join(dir, file), 'utf-8')),
    )
    .join('\n')
}

/**
 * Um aviso por versão e por plugin que saiu, ou nada. O que o código do projeto cita não entra: ele tem uso. Na imagem Docker não há o código
 * para olhar, e ninguém é avisado: já foi no desenvolvimento.
 */
export function removedVariableNotices(
  env: Record<string, string | undefined> = process.env,
  root = process.cwd(),
): string[] {
  const defined = Object.entries(REMOVED)
    .map(([version, names]) => ({ version, names: names.filter((name) => env[name]?.trim()) }))
    .filter(({ names }) => names.length > 0)
  const ofPlugin = OF_PLUGIN.map((entry) => ({ ...entry, names: entry.names.filter((name) => env[name]?.trim()) }))
  if (!existsSync(join(root, 'app', 'server'))) return []
  if (defined.length === 0 && ofPlugin.every(({ names }) => names.length === 0)) return []

  const source = projectSource(root)
  const fromPlugins = ofPlugin.flatMap(({ version, plugin: name, names }) => {
    const plugin = `@fluxstack/${name}`
    const unused = names.filter((name) => !new RegExp(`\\b${name}\\b`).test(source))
    if (unused.length === 0 || installed(root, plugin)) return []
    return [
      `Desde o FluxStack ${version}, ${plugin} não vem mais instalado, e nada lê ${unused.join(', ')} do .env.\n` +
        `Apague ${unused.length > 1 ? 'essas linhas' : 'essa linha'} ou instale o plugin: bun run cli plugin:add ${plugin}`,
    ]
  })
  const removed = defined.flatMap(({ version, names }) => {
    const unused = names.filter((name) => !new RegExp(`\\b${name}\\b`).test(source))
    const [first] = unused
    if (!first) return []
    return [
      `O FluxStack ${version} não lê mais ${unused.length > 1 ? 'estas variáveis' : 'esta variável'} do .env: ${unused.join(', ')}.\n` +
        `Apague-as ou, se o seu código as usa, declare-as em config/: config.string('${first}')`,
    ]
  })
  return [...removed, ...fromPlugins]
}
