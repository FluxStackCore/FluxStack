/**
 * Validação de secrets no boot de PRODUÇÃO.
 *
 * `JWT_SECRET` tem default 'change-me' e `APP_SESSION_SECRET` default '' para não
 * atrapalhar dev/test. Em produção esses defaults são inaceitáveis: o boot falha
 * com uma mensagem que lista o que falta configurar. Fora de produção: no-op.
 */

export interface SecretsInput {
  nodeEnv: string | undefined
  jwtSecret: string | undefined
  sessionSecret: string | undefined
}

/** Valores que NUNCA podem ir para produção (defaults/placeholders conhecidos). */
const PLACEHOLDER_SECRETS = new Set(['change-me', 'changeme', 'secret', 'your-super-secret-jwt-key-here'])

/** Lista de problemas encontrados (vazia = ok). */
export function findInsecureSecrets(input: SecretsInput): string[] {
  if (input.nodeEnv !== 'production') return []
  const issues: string[] = []

  const jwt = (input.jwtSecret ?? '').trim()
  if (!jwt || PLACEHOLDER_SECRETS.has(jwt.toLowerCase())) {
    issues.push(
      'JWT_SECRET está vazio ou com o valor padrão ("change-me") — defina um segredo forte (ex.: `openssl rand -hex 32`).',
    )
  }

  const session = (input.sessionSecret ?? '').trim()
  if (!session || PLACEHOLDER_SECRETS.has(session.toLowerCase())) {
    issues.push('APP_SESSION_SECRET está vazio — defina um segredo forte (>= 32 caracteres).')
  }

  return issues
}

/** Lança Error se houver secrets inseguros em produção. */
export function assertProductionSecrets(input: SecretsInput): void {
  const issues = findInsecureSecrets(input)
  if (issues.length === 0) return
  throw new Error(
    '[FluxStack] Boot abortado: secrets inseguros em produção (NODE_ENV=production).\n' +
      issues.map((m) => `  - ${m}`).join('\n'),
  )
}

/** Lê do ambiente atual (usado no boot do framework). */
export function assertProductionSecretsFromEnv(env: Record<string, string | undefined> = process.env): void {
  assertProductionSecrets({
    nodeEnv: env.NODE_ENV,
    jwtSecret: env.JWT_SECRET ?? 'change-me', // mesmo default de config/system/services.config.ts
    sessionSecret: env.APP_SESSION_SECRET ?? '', // mesmo default de config/system/app.config.ts
  })
}
