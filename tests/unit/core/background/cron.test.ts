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
