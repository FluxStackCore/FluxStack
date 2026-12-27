#!/usr/bin/env bun
// Catraca de `any` do FluxStack: conta usos explícitos de `any` (e dos tipos
// frouxos `Function` e `{}`) no código-fonte de `core/` e `app/`, sem testes,
// e falha se alguma área passar do teto em scripts/any-baseline.json.
// O teto só desce: rode com --update depois de reduzir para travar o ganho.
//
//   bun scripts/check-any.ts              # verifica (CI)
//   bun scripts/check-any.ts --update     # grava a contagem atual como novo teto
//   bun scripts/check-any.ts --list core  # lista ocorrências de uma área
//
// `unknown` NÃO conta: é o tipo correto para dados de fronteira (rede, JSON)
// desde que validado antes do uso. Mesmo espírito de ../fluxstack-live/scripts/check-any.ts.

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { join, relative } from 'path'

const ROOT = join(import.meta.dir, '..')
const BASELINE = join(import.meta.dir, 'any-baseline.json')
const AREAS = ['core', 'app'] as const
type Area = (typeof AREAS)[number]

const SKIP_DIRS = new Set(['node_modules', 'dist', '__tests__', 'tests', '__mocks__', '.vite'])

/** `: any`, `as any`, `<any>`, `any[]`, `any>`, `, any`, `(any)` — fora de comentários e strings. */
const ANY_RE = /(?::\s*any\b|\bas\s+any\b|<any>|\bany\[\]|\bany>|,\s*any\b|\(any\))/g
/**
 * `Function` como tipo e `{}` como argumento de tipo genérico (`Foo<A, {}, B>`).
 * `{}` em posição de valor (`config: {}`, `cond ? x : {}`) não conta — regex não
 * distingue de anotação, então só o caso genérico (inequívoco) entra.
 */
const LOOSE_RE =
  /(?::\s*Function\b|\bas\s+Function\b|<Function>|,\s*Function\s*>|\bFunction\[\]|<\s*\{\}|\w\s*,\s*\{\}\s*(?=>|,\s*\w+\s*>))/g

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(name) && !/\.(test|spec|bench)\.tsx?$/.test(name) && !name.endsWith('.d.ts'))
      out.push(full)
  }
}

/** Remove comentários e conteúdo de strings/template literals (preserva quebras de linha). */
function stripNonCode(src: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, ' ')
  return src
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, blank)
    .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, blank)
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

interface AreaCount {
  total: number
  any: number
  loose: number
  hits: string[]
}

function countArea(area: Area): AreaCount {
  const dir = join(ROOT, area)
  const result: AreaCount = { total: 0, any: 0, loose: 0, hits: [] }
  if (!existsSync(dir)) return result
  const files: string[] = []
  walk(dir, files)
  for (const f of files) {
    stripNonCode(readFileSync(f, 'utf8'))
      .split('\n')
      .forEach((line, i) => {
        const anyHits = line.match(ANY_RE)?.length ?? 0
        const looseHits = line.match(LOOSE_RE)?.length ?? 0
        result.any += anyHits
        result.loose += looseHits
        for (let k = 0; k < anyHits + looseHits; k++) {
          result.hits.push(`${relative(ROOT, f).replace(/\\/g, '/')}:${i + 1}: ${line.trim()}`)
        }
      })
  }
  result.total = result.any + result.loose
  return result
}

const args = process.argv.slice(2)

if (args[0] === '--list') {
  const area = (AREAS as readonly string[]).includes(args[1] ?? '') ? (args[1] as Area) : 'core'
  for (const h of countArea(area).hits) console.log(h)
  process.exit(0)
}

const current = Object.fromEntries(AREAS.map((a) => [a, countArea(a)])) as Record<Area, AreaCount>
const total = AREAS.reduce((sum, a) => sum + current[a].total, 0)

if (args[0] === '--update') {
  const areas = Object.fromEntries(AREAS.map((a) => [a, current[a].total]))
  writeFileSync(BASELINE, JSON.stringify({ total, areas }, null, 2) + '\n')
  console.log(`any-baseline atualizado: ${total} no total`)
  for (const a of AREAS)
    console.log(`  ${a.padEnd(6)} ${current[a].total} (any ${current[a].any}, Function/{} ${current[a].loose})`)
  process.exit(0)
}

function readBaseline(): Record<string, number> {
  if (!existsSync(BASELINE)) return {}
  const parsed: unknown = JSON.parse(readFileSync(BASELINE, 'utf8'))
  if (typeof parsed !== 'object' || parsed === null || !('areas' in parsed)) return {}
  const areas = (parsed as { areas: unknown }).areas
  if (typeof areas !== 'object' || areas === null) return {}
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(areas)) if (typeof v === 'number') out[k] = v
  return out
}

const baseline = readBaseline()
let failed = false
for (const a of AREAS) {
  const max = baseline[a] ?? 0
  const now = current[a].total
  const mark = now > max ? '✗' : now < max ? '↓' : '✓'
  if (now > max) failed = true
  console.log(
    `${mark} ${a.padEnd(6)} ${String(now).padStart(4)} / teto ${max}  (any ${current[a].any}, Function/{} ${current[a].loose})`,
  )
}
console.log(`total: ${total}`)
if (failed) {
  console.error('\nNovos `any`/`Function`/`{}` introduzidos. Tipar corretamente (ou `unknown` + validação).')
  process.exit(1)
}
