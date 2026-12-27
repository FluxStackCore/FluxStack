/**
 * Chave que cifra (AES-GCM) os valores capturados por uma ação declarada DENTRO de um
 * server component. Eles vão no HTML e voltam no envio.
 *
 * Sem `RSC_ACTIONS_KEY`, cada build sorteia a sua e a grava em
 * `dist/rsc/__vite_rsc_encryption_key.js`: instâncias do mesmo build se entendem, e um
 * formulário aberto antes de um deploy deixa de funcionar depois dele. Com ela, a chave é
 * lida ao ligar e vale entre builds e instâncias.
 */
import { createHash, randomBytes } from 'crypto'

const KEY_BYTES = 32

/** Expressão que o plugin-rsc grava no bundle e avalia em tempo de execução. */
export function actionKeyExpression(): string {
  return `process.env.RSC_ACTIONS_KEY || ${JSON.stringify(randomBytes(KEY_BYTES).toString('base64'))}`
}

/** Falha ao ligar, e não no primeiro envio. */
export function assertActionKey(key: string | undefined = process.env.RSC_ACTIONS_KEY): void {
  if (!key) return
  if (Buffer.from(key, 'base64').length !== KEY_BYTES || !/^[A-Za-z0-9+/]+=*$/.test(key)) {
    throw new Error('RSC_ACTIONS_KEY inválida: use 32 bytes em base64 (openssl rand -base64 32).')
  }
}

/** Identifica a chave sem revelá-la; '' é a sorteada no build. */
export function actionKeyId(key: string | undefined = process.env.RSC_ACTIONS_KEY): string {
  return key ? createHash('sha256').update(`rsc-actions:${key}`).digest('hex').slice(0, 16) : ''
}
