/**
 * Conflitos que o Git vê e que não são uma escolha: o dono acrescentou uma linha colada numa que a versão nova trocou ou
 * tirou. Só vale para linha que se basta; no resto, quem decide é ele.
 */

/** Import ou reexport, `.use(...)`, item de lista numa linha só, comentário ou linha vazia. */
const WHOLE_LINE =
  /^\s*(?:(?:import|export)\b[^'"]*\bfrom\s*['"][^'"]+['"];?|import\s*['"][^'"]+['"];?|\.use\([\w$.]+(?:\(\))?\)|\{.*\},|\/\/.*)?\s*$/

const HUNK = /^<<<<<<< .*\n([\s\S]*?)^\|\|\|\|\|\|\| .*\n([\s\S]*?)^=======\n([\s\S]*?)^>>>>>>> .*\n/gm

const linesOf = (text = '') => text.split('\n').slice(0, -1)

/** O que `mine` tem além de `base`, antes e depois dela; `undefined` se ele não só acrescentou. */
function inserted(mine: string[], base: string[], removed: boolean): [string[], string[]] | undefined {
  if (removed) {
    // A versão nova tirou tudo: as linhas do dono podem estar entre as tiradas.
    const extra: string[] = []
    let next = 0
    for (const line of mine) {
      if (line === base[next]) next++
      else extra.push(line)
    }
    return next === base.length ? [extra, []] : undefined
  }
  if (base.length === 0) return [mine, []]
  const at = mine.findIndex((_, i) => base.every((line, j) => mine[i + j] === line))
  return at < 0 ? undefined : [mine.slice(0, at), mine.slice(at + base.length)]
}

/**
 * @param merged arquivo com os conflitos no formato `diff3` (o do dono, a base e o novo)
 * @returns o arquivo sem conflito nenhum, ou `undefined` se algum pede uma escolha
 */
export function joinInserts(merged: string): string | undefined {
  let open = false
  const joined = merged.replace(HUNK, (whole: string, mineText: string, baseText: string, theirsText: string) => {
    const theirs = linesOf(theirsText)
    const around = inserted(linesOf(mineText), linesOf(baseText), theirs.length === 0)
    if (!around?.flat().every((line) => WHOLE_LINE.test(line))) {
      open = true
      return whole
    }
    const [before, after] = around.map((lines) => lines.filter((line) => line === '' || !theirs.includes(line)))
    return [...(before ?? []), ...theirs, ...(after ?? [])].map((line) => `${line}\n`).join('')
  })
  return open || joined === merged || /^(<<<<<<<|>>>>>>>) /m.test(joined) ? undefined : joined
}
