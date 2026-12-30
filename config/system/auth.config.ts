/**
 * Auth Configuration
 *
 * Configuração do sistema de autenticação.
 * Inspirado no config/auth.php do Laravel.
 *
 * Guards: COMO autenticar (session, token, jwt...)
 * Providers: ONDE buscar usuários (memory, database...)
 */

import { defineNestedConfig, config } from '../../core/config/define'

// ===== Defaults =====

const defaultsSchema = {
  guard: config.enum('AUTH_DEFAULT_GUARD', ['session', 'token'] as const, 'session'),
} as const

// ===== Password Hashing =====

const passwordsSchema = {
  hashAlgorithm: config.enum('AUTH_HASH_ALGORITHM', ['bcrypt', 'argon2id'] as const, 'bcrypt'),
  bcryptRounds: config.number('AUTH_BCRYPT_ROUNDS', 10),
} as const

// ===== Rate Limiting =====

const rateLimitSchema = {
  maxAttempts: config.number('AUTH_RATE_LIMIT_MAX_ATTEMPTS', 5),
  decaySeconds: config.number('AUTH_RATE_LIMIT_DECAY_SECONDS', 60),
  // Contas criadas por hora a partir do mesmo IP.
  registrationsPerHour: config.number('AUTH_REGISTRATIONS_PER_HOUR', 20),
} as const

// ===== Token Guard =====

const tokenSchema = {
  ttl: config.number('AUTH_TOKEN_TTL', 86400),
} as const

// ===== Sessões e tokens abertos =====

const sessionsSchema = {
  /** Por usuário; ao passar, o mais antigo dele deixa de valer. 0 = sem teto. */
  maxPerUser: config.number('AUTH_MAX_SESSIONS_PER_USER', 20),
} as const

export const authConfig = defineNestedConfig({
  defaults: defaultsSchema,
  passwords: passwordsSchema,
  rateLimit: rateLimitSchema,
  token: tokenSchema,
  sessions: sessionsSchema,
})

export type AuthConfig = typeof authConfig

export default authConfig
