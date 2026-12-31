import { describe, expect, it } from 'vitest'
import { nextRun } from '@core/server/jobs/cron'

const at = (text: string) => new Date(text) // hora local, como o cron
const next = (cron: string, from: string) => nextRun(cron, at(from))

describe('nextRun', () => {
  it('minuto, hora, passo, lista e intervalo', () => {
    expect(next('* * * * *', '2026-05-10T10:00:30')).toEqual(at('2026-05-10T10:01:00'))
    expect(next('*/15 * * * *', '2026-05-10T10:07:00')).toEqual(at('2026-05-10T10:15:00'))
    expect(next('0 3 * * *', '2026-05-10T03:00:00')).toEqual(at('2026-05-11T03:00:00'))
    expect(next('30 8,18 * * *', '2026-05-10T09:00:00')).toEqual(at('2026-05-10T18:30:00'))
    expect(next('0 9-11 * * *', '2026-05-10T11:30:00')).toEqual(at('2026-05-11T09:00:00'))
    expect(next('5/20 * * * *', '2026-05-10T10:26:00')).toEqual(at('2026-05-10T10:45:00'))
  })

  it('dia da semana (0 e 7 são domingo), mês e fim de ano', () => {
    expect(next('0 9 * * 1-5', '2026-05-08T10:00:00')).toEqual(at('2026-05-11T09:00:00')) // sexta → segunda
    expect(next('0 0 * * 7', '2026-05-08T10:00:00')).toEqual(at('2026-05-10T00:00:00'))
    expect(next('0 0 1 1 *', '2026-05-08T10:00:00')).toEqual(at('2027-01-01T00:00:00'))
    expect(next('0 0 29 2 *', '2026-05-08T10:00:00')).toEqual(at('2028-02-29T00:00:00'))
  })

  it('dia do mês e da semana juntos: vale qualquer um dos dois, como no cron', () => {
    expect(next('0 0 13 * 5', '2026-05-09T00:00:00')).toEqual(at('2026-05-13T00:00:00'))
    expect(next('0 0 13 * 5', '2026-05-13T00:00:00')).toEqual(at('2026-05-15T00:00:00'))
  })

  it('mudança do horário de verão: hora marcada roda uma vez por dia; com * vale o tempo corrido', () => {
    const zone = process.env.TZ
    /** Quantas vezes roda em cada dia, de `from` (UTC) em diante. */
    const perDay = (tz: string, cron: string, from: string, runs: number) => {
      process.env.TZ = tz
      const found: string[] = []
      for (let date = new Date(from); found.length < runs; ) {
        date = nextRun(cron, date)
        found.push(`${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`)
      }
      return found
    }
    try {
      // O relógio adianta: à meia-noite em Santiago, às 2h em Nova York
      const santiago = perDay('America/Santiago', '0 0 * * *', '2027-09-03T12:00:00Z', 3)
      expect(santiago).toEqual(['4 0:00', '5 1:00', '6 0:00'])
      const spring = '2027-03-13T12:00:00Z'
      expect(perDay('America/New_York', '30 2 * * *', spring, 3)).toEqual(['14 3:30', '15 2:30', '16 2:30'])
      expect(perDay('America/New_York', '0 2,3 * * *', spring, 3)).toEqual(['14 3:00', '15 2:00', '15 3:00'])
      expect(perDay('America/New_York', '0 */2 * * *', '2027-03-14T05:30:00Z', 2)).toEqual(['14 4:00', '14 6:00'])
      // Atrasa: a hora se repete
      const april = '2027-04-02T12:00:00Z'
      expect(perDay('America/Santiago', '30 23 * * *', april, 3)).toEqual(['2 23:30', '3 23:30', '4 23:30'])
      const autumn = '2027-11-07T04:30:00Z'
      expect(perDay('America/New_York', '30 1 * * *', autumn, 2)).toEqual(['7 1:30', '8 1:30'])
      expect(perDay('America/New_York', '0 * * * *', autumn, 3)).toEqual(['7 1:00', '7 1:00', '7 2:00'])
      expect(perDay('Australia/Lord_Howe', '0 * * * *', '2027-04-03T13:30:00Z', 3)).toEqual([
        '4 1:00',
        '4 2:00',
        '4 3:00',
      ])
    } finally {
      if (zone === undefined) delete process.env.TZ
      else process.env.TZ = zone
    }
  })

  it('recusa o que não é cron, com o texto recebido', () => {
    for (const wrong of [
      '',
      '* * * *',
      '60 * * * *',
      '* 24 * * *',
      '* * 0 * *',
      '*/0 * * * *',
      '5-1 * * * *',
      'a * * * *',
      '1.5 * * * *',
      '* * * * 8',
    ])
      expect(() => nextRun(wrong, new Date()), wrong).toThrow(/cron/i)
    expect(() => nextRun('0 0 30 2 *', new Date())).toThrow(/nunca/)
  })
})
