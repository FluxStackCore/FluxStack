/** O que o CHANGELOG pede de quem atualiza de uma versão para outra. */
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

/** A primeira frase, sem quebrar em `1.24.0` nem em `.env`. */
function firstSentence(text: string): string {
  const end = /\.(?=\s+[A-ZÀ-Ú`])/.exec(text)
  return end ? text.slice(0, end.index + 1) : text
}

/** No começo da linha do CHANGELOG, diz que ela só vale num modo: `- (páginas no servidor) ...`. */
const ONLY_FOR: Record<string, RenderMode> = { 'páginas no servidor': 'ssr', SPA: 'spa' }

/**
 * As linhas de "Mudanças que pedem atenção" das versões depois de `from` e até `to`, da mais nova para a mais velha,
 * sem as que só valem no outro modo.
 */
export function attentionNotes(changelog: string, from: string, to: string, mode: RenderMode): string[] {
  const notes: string[] = []
  let [inRange, inSection] = [false, false]
  for (const line of changelog.split(/\r?\n/)) {
    const version = /^## \[([^\]]+)\]/.exec(line)?.[1]
    if (version) {
      inRange = isVersion(version) && compareVersions(version, from) > 0 && compareVersions(version, to) <= 0
      inSection = false
    } else if (line.startsWith('### ')) inSection = line.startsWith('### Mudanças que pedem atenção')
    else if (inRange && inSection && line.startsWith('- ')) {
      const [, label = '', text = ''] = /^- (?:\((páginas no servidor|SPA)\) )?(.*)$/.exec(line) ?? []
      if (!label || ONLY_FOR[label] === mode) notes.push(firstSentence(text).replaceAll('**', ''))
    }
  }
  return notes
}
