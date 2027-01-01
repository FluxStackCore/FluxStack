/**
 * O `--max` do check-speed.ts: diz se algo ficou lento demais, pelas razões (agora / antes) de cada rodada.
 *
 * - Páginas e processador do build: vale a rodada do meio.
 * - Relógio do build: só acusa se todas as rodadas passaram, porque ele varia mais com a máquina ocupada. Mas é o único
 *   que vê trabalho que saiu do paralelo e virou fila: o processador gasta o mesmo, e o build demora mais.
 * - Fases do build: não conta. Servem para achar onde está a diferença.
 */
export function overLimit(what: string, ratios: readonly number[], limit: number): boolean {
  const sorted = ratios.toSorted((a, b) => a - b)
  const middle = sorted[Math.floor(sorted.length / 2)] ?? 0
  if (what.startsWith('página') || what.endsWith('processador')) return middle > limit
  return what.startsWith('build') && (sorted[0] ?? 0) > limit
}
