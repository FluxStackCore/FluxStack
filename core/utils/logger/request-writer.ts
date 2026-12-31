/**
 * FluxStack Logger — gravador rápido dos logs de requisição HTTP
 *
 * O log de requisição roda uma vez por request. Pelo winston, cada linha passa
 * pelo pipeline de formatos de 1 transporte de console + 4 de arquivo, de forma
 * síncrona — medido: ~24 µs por linha, derrubando a vazão do servidor de ~10k
 * para ~2,5k req/s. Aqui:
 *  - a linha do console sai idêntica à do winston;
 *  - os arquivos seguem o mesmo layout (`logs/http/<data>-all|errors|warnings|info.log`,
 *    mesmo formato de linha, mesmas regras de nível);
 *  - o carimbo de hora é formatado uma vez por segundo;
 *  - tudo é gravado em lote, uma vez por volta do event loop (arquivos de forma assíncrona,
 *    preservando a ordem). Custo medido: ~0,7 µs por linha.
 *
 * Com `LOG_FORMAT=json` a linha já chega pronta e vai como está.
 * Com `dateFormat` personalizado o caminho antigo (winston) continua sendo usado.
 */

import chalk from 'chalk'
import { appendFile, mkdir, readdir, stat, unlink } from 'fs/promises'
import { join } from 'path'
import { LOGGER_CONFIG } from './config'
import { LOG_SYMBOLS, LEVEL_COLORS } from './colors'

export type RequestLogLevel = 'info' | 'warn' | 'error'

const DEFAULT_DATE_FORMAT = 'YYYY-MM-DD HH:mm:ss'
const LEVEL_RANK: Record<string, number> = { error: 0, warn: 1, info: 2, debug: 3 }
/** Acima disso o lote é gravado na hora (evita acumular muito sob carga alta). */
const MAX_BUFFER_CHARS = 64 * 1024

/** O caminho rápido vale para esta configuração? */
export function canUseFastRequestLog(): boolean {
  return LOGGER_CONFIG.format === 'json' || LOGGER_CONFIG.dateFormat === DEFAULT_DATE_FORMAT
}

/** O nível está habilitado na config (`LOG_LEVEL`)? */
export function isRequestLevelEnabled(level: RequestLogLevel): boolean {
  return (LEVEL_RANK[level] ?? 2) <= (LEVEL_RANK[LOGGER_CONFIG.level] ?? 2)
}

// ─── Carimbo de hora (recalculado só quando o segundo muda) ───────────────────

const pad = (n: number): string => (n < 10 ? `0${n}` : String(n))

let cachedSecond = -1
let cachedPlainStamp = ''
let cachedColorStamp = ''
let cachedDate = ''

function refreshStamp(nowMs: number): void {
  const second = Math.floor(nowMs / 1000)
  if (second === cachedSecond) return
  const d = new Date(nowMs)
  cachedSecond = second
  cachedDate = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  cachedPlainStamp = `[${cachedDate} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}]`
  cachedColorStamp = chalk.gray(cachedPlainStamp)
}

// ─── Formato ──────────────────────────────────────────────────────────────────

const consolePrefix: Record<RequestLogLevel, string> = {
  info: LOG_SYMBOLS.info,
  warn: LOG_SYMBOLS.warn,
  error: LOG_SYMBOLS.error,
}
const consoleLabel: Record<RequestLogLevel, string> = {
  info: LEVEL_COLORS.info('INFO '),
  warn: LEVEL_COLORS.warn('WARN '),
  error: LEVEL_COLORS.error('ERROR'),
}

/** Linha de console no mesmo formato do winston. */
export function formatRequestLine(level: RequestLogLevel, message: string, nowMs = Date.now()): string {
  refreshStamp(nowMs)
  if (LOGGER_CONFIG.format === 'json') return message
  return `${consolePrefix[level]} ${cachedColorStamp} ${consoleLabel[level]} ${message}`
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: remover códigos ANSI (ESC) é intencional
const ANSI = /\u001b\[[0-9;]*m/g

/** Linha de arquivo no mesmo formato do winston: `[ts] [LEVEL]: msg` sem cores. */
export function formatRequestFileLine(level: RequestLogLevel, message: string, nowMs = Date.now()): string {
  refreshStamp(nowMs)
  if (LOGGER_CONFIG.format === 'json') return message
  return `${cachedPlainStamp} [${level.toUpperCase()}]: ${message.replace(ANSI, '')}`
}

// ─── Arquivos (mesmo layout dos transportes do winston) ──────────────────────

type FileKind = 'all' | 'errors' | 'warnings' | 'info'

/** Em quais arquivos cada nível entra (regras de nível dos transportes do winston). */
const FILES_FOR_LEVEL: Record<RequestLogLevel, readonly FileKind[]> = {
  error: ['all', 'errors', 'warnings', 'info'],
  warn: ['all', 'warnings', 'info'],
  info: ['all', 'info'],
}

/** "20m" → bytes. Inválido/ausente → Infinity (sem divisão por tamanho). */
export function parseSize(size: string | undefined): number {
  const match = /^(\d+(?:\.\d+)?)\s*([kmg]?)b?$/i.exec(size?.trim() ?? '')
  if (!match) return Infinity
  const unit = match[2]?.toLowerCase()
  const mult = unit === 'k' ? 1024 : unit === 'm' ? 1024 ** 2 : unit === 'g' ? 1024 ** 3 : 1
  return Number(match[1]) * mult
}

/** "14d" → 14. Inválido → undefined (sem limpeza). */
export function parseRetentionDays(maxFiles: string | undefined): number | undefined {
  const match = /^(\d+)d$/i.exec(maxFiles?.trim() ?? '')
  return match ? Number(match[1]) : undefined
}

interface FileState {
  date: string
  part: number
  bytes: number
  ready: Promise<void>
}

let logDir = join(process.cwd(), 'logs', 'http')
const fileStates = new Map<FileKind, FileState>()
/** Cadeia de gravação: lotes de arquivo saem em ordem, um após o outro. */
let fileChain: Promise<void> = Promise.resolve()
let dirReady: Promise<void> | null = null
let lastCleanupDate = ''

/** @internal Testes: troca o diretório dos arquivos de log de requisição. */
export function setRequestLogDir(dir: string): void {
  logDir = dir
  fileStates.clear()
  dirReady = null
  lastCleanupDate = ''
}

function fileName(kind: FileKind, date: string, part: number): string {
  // Mesma nomeação do winston-daily-rotate-file ao dividir por tamanho: `<data>-all.log.1`
  return join(logDir, part === 0 ? `${date}-${kind}.log` : `${date}-${kind}.log.${part}`)
}

async function currentSize(path: string): Promise<number> {
  try {
    return (await stat(path)).size
  } catch {
    return 0
  }
}

/** Remove arquivos de log de requisição mais antigos que `maxFiles` dias (best-effort). */
async function cleanupOldFiles(today: string): Promise<void> {
  const retentionDays = parseRetentionDays(LOGGER_CONFIG.maxFiles)
  if (retentionDays === undefined || lastCleanupDate === today) return
  lastCleanupDate = today
  const limit = Date.parse(today) - retentionDays * 86_400_000
  try {
    for (const name of await readdir(logDir)) {
      const day = /^(\d{4}-\d{2}-\d{2})-/.exec(name)?.[1]
      if (day && Date.parse(day) < limit) await unlink(join(logDir, name)).catch(() => undefined)
    }
  } catch {
    // diretório ausente ou sem permissão: nada a limpar
  }
}

async function appendToFile(kind: FileKind, date: string, chunk: string): Promise<void> {
  let state = fileStates.get(kind)
  if (!state || state.date !== date) {
    const path = fileName(kind, date, 0)
    state = {
      date,
      part: 0,
      bytes: 0,
      ready: currentSize(path).then((size) => {
        state!.bytes = size
      }),
    }
    fileStates.set(kind, state)
  }
  await state.ready
  if (state.bytes > 0 && state.bytes + chunk.length > parseSize(LOGGER_CONFIG.maxSize)) {
    state.part += 1
    state.bytes = await currentSize(fileName(kind, date, state.part))
  }
  await appendFile(fileName(kind, date, state.part), chunk)
  state.bytes += Buffer.byteLength(chunk)
}

// ─── Buffer e flush ───────────────────────────────────────────────────────────

type Sink = (chunk: string) => void

const defaultSink: Sink = (chunk) => {
  process.stdout.write(chunk)
}
let consoleSink: Sink = defaultSink
let consoleBuffer = ''
const fileBuffers: Record<FileKind, string> = { all: '', errors: '', warnings: '', info: '' }
let fileBufferDate = ''
let pendingChars = 0
let scheduled = false

function writeFileBatch(date: string, batch: Record<FileKind, string>): void {
  fileChain = fileChain
    .then(async () => {
      dirReady ??= mkdir(logDir, { recursive: true }).then(() => undefined)
      await dirReady
      for (const kind of Object.keys(batch) as FileKind[]) {
        if (batch[kind]) await appendToFile(kind, date, batch[kind])
      }
      await cleanupOldFiles(date)
    })
    .catch(() => {
      // falha de disco não pode derrubar o servidor; o console continua recebendo as linhas
      dirReady = null
    })
}

function flush(): void {
  scheduled = false
  pendingChars = 0
  if (consoleBuffer !== '') {
    const chunk = consoleBuffer
    consoleBuffer = ''
    consoleSink(chunk)
  }
  if (LOGGER_CONFIG.logToFile && fileBufferDate !== '') {
    const batch = { ...fileBuffers }
    fileBuffers.all = fileBuffers.errors = fileBuffers.warnings = fileBuffers.info = ''
    writeFileBatch(fileBufferDate, batch)
  }
}

/** Enfileira uma linha de log de requisição (console + arquivos, gravação em lote). */
export function writeRequestLine(level: RequestLogLevel, message: string): void {
  const now = Date.now()
  const line = formatRequestLine(level, message, now) + '\n'
  consoleBuffer += line
  pendingChars += line.length

  if (LOGGER_CONFIG.logToFile) {
    // Virou o dia: o lote anterior vai para os arquivos da data anterior.
    if (fileBufferDate !== '' && fileBufferDate !== cachedDate) flush()
    fileBufferDate = cachedDate
    const fileLine = formatRequestFileLine(level, message, now) + '\n'
    for (const kind of FILES_FOR_LEVEL[level]) fileBuffers[kind] += fileLine
  }

  if (pendingChars >= MAX_BUFFER_CHARS) {
    flush()
  } else if (!scheduled) {
    scheduled = true
    setImmediate(flush)
  }
}

/** Grava imediatamente o que estiver pendente e espera os arquivos terminarem. */
export async function flushRequestLog(): Promise<void> {
  flush()
  await fileChain
}

/** @internal Testes: troca o destino do console. Retorna função que restaura. */
export function setRequestLogSink(next: Sink): () => void {
  flush()
  consoleSink = next
  return () => {
    flush()
    consoleSink = defaultSink
  }
}

// Não perder linhas pendentes de console quando o processo encerra.
process.once('beforeExit', flush)
process.once('exit', flush)
