/**
 * Aviso de falha de segurança conhecida nas dependências, no `dev` e no `build`.
 *
 * O que sai da máquina: nome e versão dos pacotes do bun.lock que vieram do npm público, para o endereço que os
 * serviu. O `bun audit` não serve aqui: ele manda ao npm também os pacotes de um registro privado, quando a máquina
 * não tem a configuração desse registro.
 */

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { isJsonObject } from '../utils/json'

const ADVISORIES_URL = 'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk'
const ONE_DAY = 24 * 60 * 60 * 1000
const TIMEOUT_MS = 5000

/** O que atende pedidos ou monta as páginas: uma falha aqui alcança o site. */
const FRAMEWORK =
  /^(fluxstack|react|react-dom|react-server-dom-webpack|react-router|elysia|vite|@vitejs\/.+|@elysiajs\/.+|@fluxstack\/.+)$/

const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/

export type InstalledPackages = Record<string, string[]>

/**
 * O Swagger traz um zod antigo e não aceita outro. Ali ele só lê a configuração da página de documentação, nunca
 * dados de visitantes: avisar assustaria quem acabou de criar o projeto, sem haver o que fazer.
 */
function onlySwaggerUsesZod(lock: Record<string, unknown>): boolean {
  const { packages, workspaces } = lock
  const owners = [
    ...Object.values(isJsonObject(workspaces) ? workspaces : {}).map((info) => ['', info]),
    ...Object.values(isJsonObject(packages) ? packages : {}).map((entry) =>
      Array.isArray(entry) ? [entry[0], entry[2]] : [],
    ),
  ]
  return owners.every(([id, info]) => {
    if (String(id).startsWith('@scalar/') || !isJsonObject(info)) return true
    return ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].every((kind) => {
      const group = info[kind]
      return !isJsonObject(group) || !('zod' in group)
    })
  })
}

/**
 * Só o que veio do npm público. No bun.lock, o segundo item da entrada é o endereço do pacote: vazio é o npm, e
 * outro registro aparece por extenso. Pasta, Git, .tgz e workspace não têm versão depois do `@`.
 */
export function publicPackages(lockfile: string): InstalledPackages {
  const lock: unknown = JSON.parse(lockfile.replace(/,(\s*[}\]])/g, '$1'))
  const found: InstalledPackages = {}
  if (!isJsonObject(lock) || !isJsonObject(lock.packages)) return found
  const ignoreZod = onlySwaggerUsesZod(lock)
  for (const entry of Object.values(lock.packages)) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'string' || entry[1] !== '') continue
    const at = entry[0].lastIndexOf('@')
    const [name, version] = [entry[0].slice(0, at), entry[0].slice(at + 1)]
    if (at <= 0 || !EXACT_VERSION.test(version) || (ignoreZod && name === 'zod')) continue
    const versions = (found[name] ??= [])
    if (!versions.includes(version)) versions.push(version)
  }
  return found
}

export interface Finding {
  name: string
  version: string
  title: string
  severity: string
  url: string
  /** A faixa com a falha, como `<4.6.6`. */
  range: string
}

type Satisfies = (version: string, range: string) => boolean

export function findingsIn(response: unknown, installed: InstalledPackages, satisfies: Satisfies): Finding[] {
  if (!isJsonObject(response)) return []
  const findings: Finding[] = []
  for (const [name, advisories] of Object.entries(response)) {
    if (!Array.isArray(advisories)) continue
    for (const advisory of advisories as unknown[]) {
      if (!isJsonObject(advisory)) continue
      const { title, severity, url, vulnerable_versions: range } = advisory
      if (typeof range !== 'string') continue
      for (const version of installed[name] ?? []) {
        if (!satisfies(version, range)) continue
        findings.push({ name, version, range, title: String(title), severity: String(severity), url: String(url) })
      }
    }
  }
  return findings
}

/** Falhas conhecidas de uma versão de um pacote do npm. */
export async function advisoriesFor(name: string, version: string): Promise<Finding[]> {
  const installed = { [name]: [version] }
  const response = await askNpm(JSON.stringify(installed), AbortSignal.timeout(TIMEOUT_MS))
  return findingsIn(response, installed, Bun.semver.satisfies)
}

/** `>=19.0.0 <19.3.1 || <18.2.1`, com a 19.2.0 instalada → 19.3.1. */
function fixedIn(finding: Finding, satisfies: Satisfies): string {
  const part = finding.range.split('||').find((range) => satisfies(finding.version, range)) ?? ''
  const fixed = /<\s*(\d[\w.-]*)\s*$/.exec(part)?.[1]
  return fixed ? `use a ${fixed} ou mais nova` : 'ainda sem versão corrigida; veja o aviso'
}

export function securityNotice(findings: Finding[], direct: Set<string>, satisfies: Satisfies): string {
  const serious = findings.filter(({ name, severity }) => FRAMEWORK.test(name) || /^(high|critical)$/.test(severity))
  if (serious.length === 0) return ''
  const [framework, others] = [true, false].map((wanted) =>
    serious.filter(({ name }) => FRAMEWORK.test(name) === wanted),
  )
  const describe = (finding: Finding) => [
    `  ${finding.name} ${finding.version} (${finding.severity}): ${finding.title}`,
    `    ${fixedIn(finding, satisfies)} · ${finding.url}`,
  ]
  const names = [...new Set(serious.map(({ name }) => name))]
  const update = names.filter((name) => direct.has(name))
  const inherited = names.filter((name) => !direct.has(name))
  return [
    'Falha de segurança conhecida nas dependências:',
    ...(framework?.length ? ['O que atende o seu site:', ...framework.flatMap(describe)] : []),
    ...(others?.length ? ['Outras:', ...others.flatMap(describe)] : []),
    ...(update.length > 0 ? [`Para atualizar: bun update ${update.join(' ')}`] : []),
    // O projeto pede o pacote com `~`: o `bun update` não passa do segundo número.
    ...(update.includes('fluxstack')
      ? ['O fluxstack continua com a falha? A correção está na versão nova: bun run cli upgrade']
      : []),
    ...(inherited.length > 0 ? [`Vêm de outros pacotes (bun audit fix): ${inherited.join(', ')}`] : []),
    'Próximo aviso só amanhã; lista completa com bun audit. Para desligar: SECURITY_CHECK=false no .env',
  ].join('\n')
}

/** Em CI cada execução começa do zero, e "uma vez por dia" viraria "sempre": lá, use `bun audit`. */
export const securityCheckEnabled = (configured: boolean) => configured && !process.env.CI

export interface SecurityCheckOptions {
  enabled: boolean
  cwd?: string
  request?: (body: string, signal: AbortSignal) => Promise<unknown>
  satisfies?: Satisfies
}

async function askNpm(body: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(ADVISORIES_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    signal,
  })
  if (!response.ok) throw new Error(`npm: ${response.status}`)
  return response.json()
}

/**
 * Começa a conferência em segundo plano. A função devolvida entrega o aviso se ele já chegou e desiste do que falta:
 * nada espera pela rede. `ready` é para quem continua rodando, como o `dev`.
 */
export function startSecurityCheck(options: SecurityCheckOptions): {
  ready: Promise<string>
  finish: () => string
} {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  let notice = ''
  const ready = check(options, controller.signal)
    .then((text) => (notice = text))
    // Sem internet, bun.lock de outro formato: o aviso é um extra, e nunca atrapalha.
    .catch(() => '')
    .finally(() => clearTimeout(timer))
  return {
    ready,
    finish: () => {
      controller.abort()
      return notice
    },
  }
}

async function check(options: SecurityCheckOptions, signal: AbortSignal): Promise<string> {
  const cwd = options.cwd ?? process.cwd()
  const lockfile = join(cwd, 'bun.lock')
  // Em node_modules: fica fora do Git, e some junto com o que foi conferido.
  const stamp = join(cwd, 'node_modules/.cache/fluxstack/security-check')
  if (!options.enabled || !existsSync(lockfile) || !existsSync(join(cwd, 'node_modules'))) return ''
  if (existsSync(stamp) && Date.now() - statSync(stamp).mtimeMs < ONE_DAY) return ''

  const installed = publicPackages(readFileSync(lockfile, 'utf-8'))
  if (Object.keys(installed).length === 0) return ''
  const response = await (options.request ?? askNpm)(JSON.stringify(installed), signal)
  signal.throwIfAborted()
  mkdirSync(dirname(stamp), { recursive: true })
  writeFileSync(stamp, '')

  const pkg: unknown = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf-8'))
  const { dependencies = {}, devDependencies = {} } = isJsonObject(pkg) ? pkg : {}
  const direct = new Set(
    [dependencies, devDependencies].flatMap((group) => (isJsonObject(group) ? Object.keys(group) : [])),
  )
  const satisfies = options.satisfies ?? Bun.semver.satisfies
  return securityNotice(findingsIn(response, installed, satisfies), direct, satisfies)
}
