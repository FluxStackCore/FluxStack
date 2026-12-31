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

/**
 * O próximo horário depois de `from`, na hora do servidor (variável `TZ`).
 *
 * Na mudança do horário de verão, quem tem hora marcada (`30 2 * * *`) roda uma vez por dia: a hora que não existiu passa
 * para uma hora depois, e a que se repete vale só na primeira. Com `*` na hora, vale o tempo corrido.
 */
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
    return months.has(date.getMonth() + 1) && (either ? byMonth || byWeek : byMonth && byWeek)
  }
  const anyHour = parts[1]!.startsWith('*')

  const [year, month, today] = [from.getFullYear(), from.getMonth(), from.getDate()]
  for (let i = 0; i <= 366 * YEARS_AHEAD; i++) {
    const day = new Date(year, month, today + i)
    if (!isDay(day)) continue
    const times = anyHour
      ? minutesOf(day, new Date(year, month, today + i + 1), hours, minutes)
      : timesOf(day, hours, minutes)
    const next = times.filter((time) => time > from.getTime())
    if (next.length > 0) return new Date(Math.min(...next))
  }
  throw new Error(`cron "${cron}": esse dia nunca chega.`)
}

/** Uma vez para cada hora marcada. O `Date` já leva a que não existe para depois, e escolhe a primeira das repetidas. */
const timesOf = (day: Date, hours: Set<number>, minutes: Set<number>): number[] =>
  [...hours].flatMap((hour) =>
    [...minutes].map((minute) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime()),
  )

/** Minuto a minuto pelo tempo corrido: numa hora que se repete, as duas valem. */
function minutesOf(day: Date, end: Date, hours: Set<number>, minutes: Set<number>): number[] {
  const times: number[] = []
  for (let time = day.getTime(); time < end.getTime(); time += MINUTE) {
    const date = new Date(time)
    if (hours.has(date.getHours()) && minutes.has(date.getMinutes())) times.push(time)
  }
  return times
}
