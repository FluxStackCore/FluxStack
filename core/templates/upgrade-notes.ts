/**
 * O que o CHANGELOG pede de quem atualiza de uma versão para outra.
 *
 * Cada linha de "Mudanças que pedem atenção" pode terminar com uma marca, que não aparece no texto publicado:
 *
 *   - Quem mudou `main.tsx` acrescenta a chamada nova. <!-- upgrade: precisa; mudou=src/main.tsx -->
 *
 * Tipo (um): `precisa` (o dono tem algo a fazer), `saber` (o site muda, sem nada a fazer), `acusa` (tipos, build ou o
 * servidor ao ligar dizem o que fazer: só entra na conta) e `nunca` (o `upgrade` já resolve, ou é história).
 * Âmbito (todos precisam valer): `banco=sqlite,postgres`, `alvo=1.25.0` (só para quem para nessa versão).
 * Evidência (basta uma; sem nenhuma, a linha vale para todos):
 *   `mudou=trecho`  o dono mudou, criou ou apagou um arquivo cujo caminho tem o trecho;
 *   `usa=texto`     o código que o dono mudou ou criou tem o texto, fora de linhas de comentário;
 *   `script=texto`  um script do `package.json` do projeto, como fica depois de atualizar, tem o texto;
 *   `lista=texto`   o que falta o dono fazer, listado no fim (`upgrade-pending.ts`), tem o texto;
 *   `env=NOME`      o `.env` do projeto define a variável (`PREFIXO_*`, e `NOME=valor` para um valor);
 *   `tem=caminho`   o arquivo existe no projeto.
 * `frases=2` mostra mais que a primeira frase. Linha sem marca é `precisa` para todos.
 */
import type { RenderMode } from './create-project'

const VERSION = /^\d+\.\d+\.\d+$/

export const isVersion = (text: string) => VERSION.test(text)

export function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((version) => version.split('.').map(Number))
  for (const i of [0, 1, 2]) {
    const difference = (left?.[i] ?? 0) - (right?.[i] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/** As primeiras frases, sem quebrar em `1.24.0` nem em `.env`. */
function firstSentences(text: string, count: number): string {
  const ends = [...text.matchAll(/\.(?=\s+[A-ZÀ-Ú`])/g)]
  const end = ends[count - 1]
  return end ? text.slice(0, end.index + 1) : text
}

/** No começo da linha do CHANGELOG, diz que ela só vale num modo: `- (páginas no servidor) ...`. */
const ONLY_FOR: Record<string, RenderMode> = { 'páginas no servidor': 'ssr', SPA: 'spa' }

const KINDS = ['precisa', 'saber', 'acusa', 'nunca'] as const
type Kind = (typeof KINDS)[number]
const CONDITIONS = ['banco', 'alvo', 'mudou', 'usa', 'script', 'lista', 'env', 'tem'] as const
type Condition = (typeof CONDITIONS)[number]

interface Note {
  version: string
  text: string
  mode: RenderMode | undefined
  kind: Kind
  sentences: number
  conditions: Partial<Record<Condition, string[]>>
  /** Pedaços da marca que não são nada disto. */
  unknown: string[]
}

const isKind = (token: string): token is Kind => (KINDS as readonly string[]).includes(token)
const isCondition = (name: string): name is Condition => (CONDITIONS as readonly string[]).includes(name)

function parseTag(tag: string): Pick<Note, 'kind' | 'sentences' | 'conditions' | 'unknown'> {
  const parsed: ReturnType<typeof parseTag> = { kind: 'precisa', sentences: 1, conditions: {}, unknown: [] }
  for (const token of tag
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)) {
    const at = token.indexOf('=')
    const [name, value] = at < 0 ? [token, ''] : [token.slice(0, at), token.slice(at + 1)]
    if (at < 0 && isKind(token)) parsed.kind = token
    else if (name === 'frases' && Number(value) > 0) parsed.sentences = Number(value)
    else if (isCondition(name) && value) parsed.conditions[name] = value.split(',').filter(Boolean)
    else parsed.unknown.push(token)
  }
  return parsed
}

/** As linhas de "Mudanças que pedem atenção" das versões depois de `from` e até `to`, da mais nova para a mais velha. */
function notesBetween(changelog: string, from: string, to: string): Note[] {
  const notes: Note[] = []
  let [version, inRange, inSection] = ['', false, false]
  for (const line of changelog.split(/\r?\n/)) {
    const found = /^## \[([^\]]+)\]/.exec(line)?.[1]
    if (found) {
      version = found
      inRange = isVersion(found) && compareVersions(found, from) > 0 && compareVersions(found, to) <= 0
      inSection = false
    } else if (line.startsWith('### ')) inSection = line.startsWith('### Mudanças que pedem atenção')
    else if (inRange && inSection && line.startsWith('- ')) {
      const [, label = '', body = ''] = /^- (?:\((páginas no servidor|SPA)\) )?(.*)$/.exec(line) ?? []
      const [, text = body, tag] = /^(.*?)\s*<!--\s*upgrade:(.*?)-->\s*$/.exec(body) ?? []
      const parsed = tag === undefined ? parseTag('') : parseTag(tag)
      notes.push({ version, text: text.replaceAll('**', ''), mode: label ? ONLY_FOR[label] : undefined, ...parsed })
    }
  }
  return notes
}

/** Todas as linhas que valem no modo, com a primeira frase: sem olhar o projeto. */
export function attentionNotes(changelog: string, from: string, to: string, mode: RenderMode): string[] {
  return notesBetween(changelog, from, to)
    .filter((note) => !note.mode || note.mode === mode)
    .map((note) => firstSentences(note.text, note.sentences))
}

/** O que se sabe do projeto para escolher as linhas que valem para ele. */
export interface ProjectFacts {
  mode: RenderMode
  db: string | undefined
  target: string
  /** Caminhos que o dono mudou, criou ou apagou em relação ao modelo de que partiu. */
  changed: string[]
  /** O texto dos arquivos de código que ele mudou ou criou. */
  code: string
  /** Os comandos dos scripts do `package.json`, já sem os que a versão nova tira. */
  scripts: string[]
  /** As linhas do fim do `upgrade`, com o que falta o dono fazer. */
  pending: string[]
  /** Variáveis do `.env` do projeto. */
  env: Map<string, string>
  exists: (path: string) => boolean
}

export interface ProjectNotes {
  must: string[]
  know: string[]
  /** Quantas mudanças os tipos, o build ou o servidor ao ligar acusam sozinhos. */
  checked: number
}

function envMatches(env: Map<string, string>, wanted: string): boolean {
  const [name = '', value] = wanted.split('=')
  const defined = [...env].filter(
    ([key, set]) => set.trim() !== '' && (name.endsWith('*') ? key.startsWith(name.slice(0, -1)) : key === name),
  )
  return value === undefined
    ? defined.length > 0
    : defined.some(([, set]) => set.trim().toLowerCase() === value.toLowerCase())
}

function applies({ mode, conditions, unknown }: Note, facts: ProjectFacts): boolean {
  if (mode && mode !== facts.mode) return false
  // Marca com erro: melhor mostrar a linha do que escondê-la
  if (unknown.length > 0) return true
  if (conditions.banco && !conditions.banco.includes(facts.db ?? '')) return false
  if (conditions.alvo && !conditions.alvo.includes(facts.target)) return false
  const evidence = [
    conditions.mudou?.some((part) => facts.changed.some((path) => path.includes(part))),
    conditions.usa?.some((text) => facts.code.includes(text)),
    conditions.script?.some((text) => facts.scripts.some((command) => command.includes(text))),
    conditions.lista?.some((text) => facts.pending.some((line) => line.includes(text))),
    conditions.env?.some((wanted) => envMatches(facts.env, wanted)),
    conditions.tem?.some((path) => facts.exists(path)),
  ].filter((result) => result !== undefined)
  return evidence.length === 0 || evidence.includes(true)
}

/** As linhas que valem para este projeto, separadas em o que ele precisa fazer e o que é bom saber. */
export function projectNotes(changelog: string, from: string, to: string, facts: ProjectFacts): ProjectNotes {
  const result: ProjectNotes = { must: [], know: [], checked: 0 }
  for (const note of notesBetween(changelog, from, to)) {
    if (!applies(note, facts)) continue
    const kind = note.unknown.length > 0 ? 'precisa' : note.kind
    if (kind === 'acusa') result.checked++
    else if (kind !== 'nunca')
      (kind === 'precisa' ? result.must : result.know).push(firstSentences(note.text, note.sentences))
  }
  return result
}

/** Para o teste do CHANGELOG: marcas que o `upgrade` não entende. */
export function tagProblems(changelog: string): string[] {
  return notesBetween(changelog, '0.0.0', '999.0.0').flatMap(({ version, text, unknown }) =>
    unknown.map((token) => `${version}: não entendo "${token}" em: ${firstSentences(text, 1)}`),
  )
}
