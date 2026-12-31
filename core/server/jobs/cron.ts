/** Cron de cinco campos: minuto, hora, dia do mês, mês e dia da semana (0 e 7 são domingo). */
const FIELDS = [
  ['minuto', 0, 59],
  ['hora', 0, 23],
  ['dia', 1, 31],
  ['mês', 1, 12],
  ['dia da semana', 0, 7],
] as const

/** `*`, `5`, `1-5`, `1,15`, `*\/10` e `5/20`. */
function parseField(text: string, [name, min, max]: (typeof FIELDS)[number], cron: string): Set<number> {
  const values = new Set<number>()
  for (const part of text.split(',')) {
    const match = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part)
    const [, first, last, step] = match ?? []
    const from = first === undefined ? min : Number(first)
    const to = last !== undefined ? Number(last) : first === undefined || step !== undefined ? max : from
    if (!match || from < min || to > max || from > to || step === '0') {
      throw new Error(`cron "${cron}": ${name} inválido ("${part}"). Exemplo: "0 3 * * *" é todo dia às 3h.`)
    }
    for (let value = from; value <= to; value += Number(step ?? 1)) values.add(value)
  }
  return values
}

const MINUTE = 60_000
const YEARS_AHEAD = 5

/** O próximo horário depois de `from`, na hora do servidor (variável `TZ`). */
export function nextRun(cron: string, from: Date): Date {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== FIELDS.length) {
    throw new Error(`cron "${cron}": são cinco campos (minuto hora dia mês dia-da-semana). Exemplo: "0 3 * * *".`)
  }
  const [minutes, hours, days, months, weekdays] = FIELDS.map((field, i) => parseField(parts[i]!, field, cron)) as [
    Set<number>,
    Set<number>,
    Set<number>,
    Set<number>,
    Set<number>,
  ]
  if (weekdays.has(7)) weekdays.add(0)
  // Regra do cron: com os dois campos de dia preenchidos, basta um deles bater.
  const either = parts[2] !== '*' && parts[4] !== '*'
  const isDay = (date: Date) => {
    const [byMonth, byWeek] = [days.has(date.getDate()), weekdays.has(date.getDay())]
    return either ? byMonth || byWeek : byMonth && byWeek
  }

  let date = new Date(Math.floor(from.getTime() / MINUTE) * MINUTE + MINUTE)
  const limit = from.getFullYear() + YEARS_AHEAD
  while (date.getFullYear() <= limit) {
    if (!months.has(date.getMonth() + 1)) date = new Date(date.getFullYear(), date.getMonth() + 1, 1)
    else if (!isDay(date)) date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1)
    // Soma em vez de trocar a hora do relógio: na mudança do horário de verão ela pode voltar.
    else if (!hours.has(date.getHours())) date = new Date(date.getTime() + (60 - date.getMinutes()) * MINUTE)
    else if (!minutes.has(date.getMinutes())) date = new Date(date.getTime() + MINUTE)
    else return date
  }
  throw new Error(`cron "${cron}": esse dia nunca chega.`)
}
