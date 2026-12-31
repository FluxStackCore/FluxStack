import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LOGGER_CONFIG, logger } from '@core/utils/logger'
import { flushRequestLog, setRequestLogSink } from '@core/utils/logger/request-writer'
import { indentRecord } from '@core/utils/logger/formatter'
import { formatJsonLine } from '@core/utils/logger/json'
import { newScope, runInScope } from '@core/utils/request-scope'

let lines: string[] = []
let restore: () => void
const before = { ...LOGGER_CONFIG }
beforeEach(() => {
  lines = []
  restore = setRequestLogSink((chunk) => lines.push(...chunk.trimEnd().split('\n')))
})
afterEach(() => {
  restore()
  Object.assign(LOGGER_CONFIG, before)
})

describe('id do pedido e LOG_FORMAT=json', () => {
  it('json: uma linha por pedido, com os campos separados e o id', async () => {
    Object.assign(LOGGER_CONFIG, { format: 'json', level: 'info' })
    runInScope(newScope('abc123'), () => logger.request('GET', '/item/1', 404, 12, '1.2.3.4'))
    await flushRequestLog()
    const { time, ...line } = JSON.parse(lines[0]!)
    expect(Date.parse(time)).toBeGreaterThan(0)
    expect(line).toEqual({
      level: 'warn',
      message: 'GET /item/1 404',
      requestId: 'abc123',
      method: 'GET',
      path: '/item/1',
      status: 404,
      ms: 12,
      ip: '1.2.3.4',
    })
    expect(lines).toHaveLength(1)
  })

  it('json: quebra de linha e cor não atrapalham quem lê', () => {
    const text = formatJsonLine('error', '\u001b[31mErro\u001b[39m\n  linha 2', { module: 'x' })
    expect(text).not.toContain('\n')
    expect(JSON.parse(text)).toMatchObject({ level: 'error', message: 'Erro\n  linha 2', module: 'x' })
  })

  it('texto do navegador numa mensagem não parece outro registro', () => {
    const forged = '[2026-12-31 00:00:00] INFO  POST /login → 200'
    const text = indentRecord(`Erro em sala x\n${forged}\r${forged}\u2028${forged}\u001b[2K\u001b[31mcor\u001b[39m\n`)
    expect(text.split(/[\r\n\u2028]/)).toEqual([
      'Erro em sala x',
      `    ${forged}`,
      `    ${forged}`,
      `    ${forged}\\x1b[2K\u001b[31mcor\u001b[39m`,
    ])
  })

  it('texto: o id vai no fim da linha do pedido', async () => {
    Object.assign(LOGGER_CONFIG, { format: 'pretty', level: 'info' })
    runInScope(newScope('abc123'), () => logger.request('GET', '/item/1', 200, 12))
    await flushRequestLog()
    expect(lines[0]).toContain('#abc123')
  })
})
