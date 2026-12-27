// Gravador rápido dos logs de requisição: mesmo formato do winston, arquivos com o
// mesmo layout/regras de nível, gravação em lote, divisão por tamanho e retenção.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import chalk from 'chalk'
import { mkdtempSync, rmSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { LOGGER_CONFIG } from '@core/utils/logger/config'
import { LOG_SYMBOLS, LEVEL_COLORS } from '@core/utils/logger/colors'
import {
  formatRequestLine,
  formatRequestFileLine,
  parseSize,
  parseRetentionDays,
  writeRequestLine,
  flushRequestLog,
  setRequestLogSink,
  setRequestLogDir,
  isRequestLevelEnabled,
  canUseFastRequestLog,
} from '@core/utils/logger/request-writer'

const fixed = new Date(2026, 0, 2, 3, 4, 5).getTime()
const saved = { ...LOGGER_CONFIG }
let dir = ''
let restoreSink: (() => void) | null = null
const printed: string[] = []

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'flux-reqlog-'))
  setRequestLogDir(dir)
  printed.length = 0
  restoreSink = setRequestLogSink((chunk) => {
    printed.push(chunk)
  })
})

afterEach(async () => {
  await flushRequestLog()
  restoreSink?.()
  Object.assign(LOGGER_CONFIG, saved)
  rmSync(dir, { recursive: true, force: true })
})

describe('formato', () => {
  it('linha de console idêntica à do formato de console do winston', () => {
    const expected = `${LOG_SYMBOLS.warn} ${chalk.gray('[2026-01-02 03:04:05]')} ${LEVEL_COLORS.warn('WARN ')} GET /x → 404`
    expect(formatRequestLine('warn', 'GET /x → 404', fixed)).toBe(expected)
  })

  it('linha de arquivo sem cores, no formato [ts] [LEVEL]: msg', () => {
    expect(formatRequestFileLine('error', chalk.red('falhou'), fixed)).toBe('[2026-01-02 03:04:05] [ERROR]: falhou')
  })

  it('parseSize e parseRetentionDays', () => {
    expect(parseSize('20m')).toBe(20 * 1024 * 1024)
    expect(parseSize('512k')).toBe(512 * 1024)
    expect(parseSize('1g')).toBe(1024 ** 3)
    expect(parseSize('100')).toBe(100)
    expect(parseSize('lixo')).toBe(Infinity)
    expect(parseRetentionDays('14d')).toBe(14)
    expect(parseRetentionDays('10')).toBeUndefined()
  })

  it('níveis seguem LOG_LEVEL e o caminho rápido depende do formato de data', () => {
    LOGGER_CONFIG.level = 'warn'
    expect(isRequestLevelEnabled('info')).toBe(false)
    expect(isRequestLevelEnabled('warn')).toBe(true)
    expect(canUseFastRequestLog()).toBe(true)
    LOGGER_CONFIG.dateFormat = 'DD/MM/YYYY'
    expect(canUseFastRequestLog()).toBe(false)
  })
})

describe('console em lote', () => {
  it('várias linhas no mesmo tick saem num único write', async () => {
    LOGGER_CONFIG.logToFile = false
    writeRequestLine('info', 'a')
    writeRequestLine('info', 'b')
    writeRequestLine('warn', 'c')
    expect(printed).toHaveLength(0) // ainda no buffer
    await new Promise((r) => setImmediate(r))
    expect(printed).toHaveLength(1)
    expect(printed[0]!.trimEnd().split('\n')).toHaveLength(3)
  })
})

describe('arquivos', () => {
  it('mesmo layout e regras de nível dos transportes do winston', async () => {
    LOGGER_CONFIG.logToFile = true
    writeRequestLine('info', 'I')
    writeRequestLine('warn', 'W')
    writeRequestLine('error', 'E')
    await flushRequestLog()
    const files = readdirSync(dir).sort()
    const day = files[0]!.slice(0, 10)
    const read = (kind: string) =>
      readFileSync(join(dir, `${day}-${kind}.log`), 'utf8')
        .trim()
        .split('\n')
        .map((l) => l.split(': ')[1])
    expect(read('all')).toEqual(['I', 'W', 'E'])
    expect(read('info')).toEqual(['I', 'W', 'E']) // transporte 'info' recebe info+warn+error
    expect(read('warnings')).toEqual(['W', 'E']) // 'warn' recebe warn+error
    expect(read('errors')).toEqual(['E'])
  })

  it('divide por tamanho com a nomeação do winston (-all.log.1)', async () => {
    LOGGER_CONFIG.logToFile = true
    LOGGER_CONFIG.maxSize = '200'
    for (let i = 0; i < 3; i++) {
      writeRequestLine('info', 'x'.repeat(120))
      await flushRequestLog()
    }
    const all = readdirSync(dir).filter((f) => f.includes('-all.'))
    expect(all.some((f) => f.endsWith('-all.log'))).toBe(true)
    expect(all.some((f) => f.endsWith('-all.log.1'))).toBe(true)
  })

  it('apaga arquivos mais antigos que maxFiles', async () => {
    LOGGER_CONFIG.logToFile = true
    LOGGER_CONFIG.maxFiles = '3d'
    const old = join(dir, '2020-01-01-all.log')
    writeFileSync(old, 'velho\n')
    writeRequestLine('info', 'novo')
    await flushRequestLog()
    expect(existsSync(old)).toBe(false)
  })

  it('sem LOG_TO_FILE nada é gravado em disco', async () => {
    LOGGER_CONFIG.logToFile = false
    writeRequestLine('info', 'só console')
    await flushRequestLog()
    expect(readdirSync(dir)).toEqual([])
  })
})
