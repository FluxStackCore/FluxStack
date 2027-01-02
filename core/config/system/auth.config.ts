/**
 * Auth Configuration
 *
 * Configuração do sistema de autenticação.
 * Inspirado no config/auth.php do Laravel.
 *
 * Guards: COMO autenticar (session, token, jwt...)
 * Providers: ONDE buscar usuários (memory, database...)
 */

import { defineNestedConfig, config, integerBetween } from '../define'

// ===== Defaults =====

const defaultsSchema = {
  guard: config.enum('AUTH_DEFAULT_GUARD', ['session', 'token'] as const, 'session'),
} as const

// ===== Contas =====

const accountsSchema = {
  /** `closed`: ninguém cria conta pelo site. A primeira sai de `bun run cli make:admin <email>`. */
  registration: config.enum('AUTH_REGISTRATION', ['open', 'closed'] as const, 'open'),
  /** O primeiro administrador, criado ou promovido ao ligar: um contêiner não tem a linha de comando. */
  adminEmail: config.string('AUTH_ADMIN_EMAIL', ''),
  /** A senha dele, só para criar a conta. Depois do primeiro login, troque-a no site e tire as duas do ambiente. */
  adminPassword: config.string('AUTH_ADMIN_PASSWORD', ''),
} as const

// ===== Password Hashing =====

const passwordsSchema = {
  hashAlgorithm: config.enum('AUTH_HASH_ALGORITHM', ['bcrypt', 'argon2id'] as const, 'bcrypt'),
  bcryptRounds: integerBetween('AUTH_BCRYPT_ROUNDS', 10, 4, 31),
} as const

// ===== Rate Limiting =====

const rateLimitSchema = {
  maxAttempts: integerBetween('AUTH_RATE_LIMIT_MAX_ATTEMPTS', 5, 1),
  decaySeconds: integerBetween('AUTH_RATE_LIMIT_DECAY_SECONDS', 60, 1),
  // Logins errados por hora a partir do mesmo IP, em qualquer conta. Ao passar, dali só entra quem usa um navegador
  // em que já entrou naquela conta: barra quem testa a mesma senha em muitas, e não quem divide o IP com ele.
  failuresPerHour: integerBetween('AUTH_FAILED_LOGINS_PER_HOUR', 100, 1),
  // Logins errados por dia numa conta, somando todos os endereços. Ao passar, só entra quem usa um navegador em que a
  // pessoa já entrou: um estranho não tranca a dona.
  failuresPerAccount: integerBetween('AUTH_FAILED_LOGINS_PER_ACCOUNT', 100, 1),
  // Contas criadas por hora a partir do mesmo IP. 0 = ninguém se cadastra.
  registrationsPerHour: integerBetween('AUTH_REGISTRATIONS_PER_HOUR', 20, 0),
  // Mensagens de cada tipo ("esqueci a senha", confirmar e-mail) por hora para o mesmo endereço. Um IP pede até dez vezes isso.
  emailsPerHour: integerBetween('AUTH_EMAILS_PER_HOUR', 5, 1),
} as const

// ===== Token Guard =====

const tokenSchema = {
  /** Em segundos; 0 = não vence. */
  ttl: integerBetween('AUTH_TOKEN_TTL', 86400, 0),
} as const

// ===== Sessões e tokens abertos =====

const sessionsSchema = {
  /** Por usuário; ao passar, o mais antigo dele deixa de valer. 0 = sem teto. */
  maxPerUser: integerBetween('AUTH_MAX_SESSIONS_PER_USER', 20, 0),
  /** De quantos em quantos segundos o login das conexões Live abertas é conferido de novo. */
  liveCheckSeconds: integerBetween('AUTH_LIVE_CHECK_SECONDS', 60, 1),
} as const

export const authConfig = defineNestedConfig({
  defaults: defaultsSchema,
  accounts: accountsSchema,
  passwords: passwordsSchema,
  rateLimit: rateLimitSchema,
  token: tokenSchema,
  sessions: sessionsSchema,
})

export type AuthConfig = typeof authConfig

export default authConfig
