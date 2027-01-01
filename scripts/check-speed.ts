#!/usr/bin/env bun
// Ficou mais lento? Cria dois projetos, um com o código deste repositório e outro com a última versão do npm, e mede os
// dois alternados, na mesma máquina: tempo absoluto muda de uma máquina para outra, a razão entre os dois quase não.
// Leva de um minuto e meio a dois no Linux, e mais no Windows.
//
//   bun run check:speed                    # contra a última versão do npm
//   bun run check:speed --against 1.26.0   # contra outra versão
//   bun run check:speed --against .        # contra ele mesmo: mostra quanto a máquina varia
//   bun run check:speed --max 1.3          # sai com erro se algo levar mais de 1,3 vez o tempo de antes
//   bun run check:speed --rounds 7         # mais rodadas: mais certeza, mais demora
//
// Feche o que estiver usando o processador. Diferença menor que a faixa entre as rodadas não quer dizer nada.
// Contra ele mesmo, numa máquina quase livre, a razão foi de 0,92 a 1,06: use --max 1.25, que deixa folga.
// "Processador" soma o trabalho de todos os processos do build e, com a máquina ocupada, varia bem menos que o relógio.
// No Windows não há essa conta. No build, o --max confere os dois: o processador pela rodada do meio, e o relógio só quando
// todas as rodadas passam do limite. Sem o relógio, trabalho que saiu do paralelo e virou fila passaria sem aviso.

import { mkdtempSync, rmSync } from 'fs'
import { cpus, tmpdir } from 'os'
import { join } from 'path'
import { parseArgs } from 'util'
import { overLimit } from './speed-limit'

const ROOT = join(import.meta.dir, '..')
const { values: options } = parseArgs({
  options: {
    against: { type: 'string', default: 'latest' },
    max: { type: 'string' },
    rounds: { type: 'string', default: '3' },
    port: { type: 'string', default: '4100' },
  },
})
const rounds = Number(options.rounds)
const limit = options.max === undefined ? Number.POSITIVE_INFINITY : Number(options.max)
if (!(rounds >= 1) || !(limit > 0)) throw new Error('--rounds e --max precisam de um número maior que zero')

const WINDOWS = process.platform === 'win32'

const work = mkdtempSync(join(tmpdir(), 'fluxstack-medida-'))
const startedAt = Date.now()

interface Side {
  name: string
  dir: string
  site: string
  cookie: string
  /** O que foi medido → o tempo de cada rodada, em ms. */
  times: Map<string, number[]>
}
const side = (name: string, port: number): Side => ({
  name,
  dir: join(work, name),
  site: `http://localhost:${port}`,
  cookie: '',
  times: new Map(),
})
const before = side('antes', Number(options.port))
const now = side('agora', Number(options.port) + 1)

const keep = ({ times }: Side, what: string, ms: number) => times.set(what, [...(times.get(what) ?? []), ms])
const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN

async function run(cwd: string, cmd: string[], env: Record<string, string> = {}) {
  const child = Bun.spawn(cmd, {
    cwd,
    env: { ...process.env, ...env },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  const output = Bun.stripANSI(stdout + stderr)
  if ((await child.exited) !== 0) throw new Error(`${cmd.join(' ')} falhou\n${output.slice(-4000)}`)
  return { output, cpuMs: Number(child.resourceUsage()?.cpuTime.total ?? 0) / 1000 }
}

async function build(target: Side, mode: 'páginas no servidor' | 'SPA', measured: boolean) {
  const from = performance.now()
  const { output, cpuMs } = await run(target.dir, ['bun', 'run', 'build'], { RSC_ENABLED: String(mode !== 'SPA') })
  if (!measured) return
  keep(target, `build, ${mode}`, performance.now() - from)
  if (!WINDOWS) keep(target, `build, ${mode}, processador`, cpuMs)
  // As fases, como o próprio build as escreve: "Pacote do navegador pronto em 2.75s".
  for (const [, phase = '', time, unit] of output.matchAll(/([\p{L}() ]+) em ([\d.]+)(ms|s)\b/gu))
    keep(target, `  ${phase.trim()} (${mode})`, Number(time) * (unit === 's' ? 1000 : 1))
}

/** Liga o servidor pronto e entra com uma conta nova. */
async function start(target: Side) {
  // Direto, e não por `bun run start`, para o processo a desligar ser o do servidor.
  const server = Bun.spawn(['bun', 'dist/index.js'], {
    cwd: target.dir,
    // Até a 1.25 a produção exigia os dois segredos.
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: new URL(target.site).port,
      JWT_SECRET: 'segredo-so-desta-medida-0123456789abcdef',
      APP_SESSION_SECRET: 'segredo-so-desta-medida-0123456789abcdef',
    },
    stdio: ['ignore', 'ignore', 'ignore'],
  })
  for (let i = 0; ; i++) {
    const response = await fetch(`${target.site}/api/health`).catch(() => null)
    if (server.exitCode !== null || i > 100) throw new Error(`o servidor de "${target.name}" não ligou`)
    if (response?.ok) break
    await Bun.sleep(200)
  }
  const cookies = (response: Response) => response.headers.getSetCookie().map((line) => line.split(';')[0] ?? '')
  const csrf = await fetch(`${target.site}/api/__csrf`)
  const { token } = (await csrf.json()) as { token: string }
  const sent = cookies(csrf)
  const response = await fetch(`${target.site}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': token, cookie: sent.join('; ') },
    body: JSON.stringify({ name: 'Medida', email: 'medida@exemplo.com', password: 'senha-da-medida' }),
  })
  if (!response.ok) throw new Error(`"${target.name}" não criou a conta: ${response.status}`)
  target.cookie = [...sent, ...cookies(response)].join('; ')
  return server
}

/** O tempo do meio de `count` pedidos seguidos da página inicial. */
async function visit({ site, cookie }: Side, cached: boolean, count: number): Promise<number> {
  const headers = { accept: 'text/html', cookie: cached ? (cookie.split('; ')[0] ?? '') : cookie }
  const times: number[] = []
  for (let i = 0; i < count; i++) {
    const from = performance.now()
    const response = await fetch(`${site}/`, { headers })
    await response.arrayBuffer()
    times.push(performance.now() - from)
    const policy = response.headers.get('cache-control') ?? ''
    if (response.status !== 200 || policy.startsWith('public') !== cached)
      throw new Error(`${site}/ respondeu ${response.status}, "${policy}"`)
  }
  return median(times)
}

/** Alterna quem vai primeiro, para o que mais estiver rodando na máquina pesar igual nos dois. */
const inTurn = (round: number) => (round % 2 ? [now, before] : [before, now])

const create = (cmd: string[], { name }: Side) => run(work, [...cmd, name, '--mode', 'ssr', '--no-git'])

/** Com o framework deste repositório: a versão dele ainda não está no npm. */
async function createLocal(target: Side) {
  await create(['bun', join(ROOT, 'create-fluxstack.ts'), '--no-install'], target)
  await run(ROOT, ['bun', 'scripts/local-framework.ts', target.dir])
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const number = (value: number, ms: boolean) => (ms ? value.toFixed(2) : (value / 1000).toFixed(2)).replace('.', ',')

function report(): boolean {
  console.log(`\n${''.padEnd(58)}${'antes'.padStart(9)}${'agora'.padStart(9)}   razão  (faixa entre as rodadas)`)
  let slower = false
  for (const what of new Set([...before.times.keys(), ...now.times.keys()])) {
    const [old = [], recent = []] = [before.times.get(what), now.times.get(what)]
    const page = what.startsWith('página')
    const cell = (values: number[]) => (values.length > 0 ? number(median(values), page) : '-').padStart(9)
    let line = `${`${what}, em ${page ? 'ms' : 's'}`.padEnd(58)}${cell(old)}${cell(recent)}`
    // Rodada com rodada: as duas pegaram a máquina no mesmo estado.
    const ratios = old.length === recent.length ? recent.map((ms, i) => ms / (old[i] ?? ms)) : []
    if (ratios.length > 0) {
      const ratio = median(ratios)
      line += `   x${number(ratio, true)}  (${number(Math.min(...ratios), true)} a ${number(Math.max(...ratios), true)})`
      if (overLimit(what, ratios, limit)) {
        slower = true
        line += `  ← passou de ${options.max}`
      }
    }
    console.log(line)
  }
  return slower
}

let failed = false
const servers: Bun.Subprocess[] = []
try {
  const { against } = options
  await createLocal(now)
  if (against === '.') await createLocal(before)
  else await create(['bunx', `create-fluxstack@${against}`], before)
  console.log(
    `Bun ${Bun.version}, ${cpus().length} núcleos. Projetos criados em ${seconds(Date.now() - startedAt)}. Medindo...`,
  )

  // A rodada 0 aquece os caches (dos pacotes, dos tipos) e fica fora da conta.
  for (const mode of ['SPA', 'páginas no servidor'] as const)
    for (let round = 0; round <= rounds; round++)
      for (const target of inTurn(round)) await build(target, mode, round > 0)

  for (const target of [before, now]) servers.push(await start(target))
  for (const cached of [false, true]) {
    for (const target of [before, now]) await visit(target, cached, 500)
    for (let round = 0; round < rounds * 5; round++)
      for (const target of inTurn(round))
        keep(target, cached ? 'página guardada' : 'página de quem entrou', await visit(target, cached, 200))
  }
  failed = report()
} catch (error) {
  failed = true
  console.error(error instanceof Error ? error.message : error)
} finally {
  for (const server of servers) server.kill()
  await Promise.all(servers.map(({ exited }) => exited))
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
console.log(`\n${failed ? 'Falhou' : 'Pronto'} em ${seconds(Date.now() - startedAt)}`)
process.exit(failed ? 1 : 0)
