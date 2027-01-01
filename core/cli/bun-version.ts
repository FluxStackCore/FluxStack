/** O `engines` dos dois package.json e os guias dizem o mesmo. */
const MINIMUM = [1, 4] as const

/** Num Bun mais antigo o build falha com erros que culpam a página, como `Unexpected keyword 'if'`. */
export function bunProblem(version: string = process.versions.bun ?? ''): string | undefined {
  const [, major, minor] = /^(\d+)\.(\d+)\./.exec(version) ?? []
  if (!major || Number(major) > MINIMUM[0]) return undefined
  if (Number(major) === MINIMUM[0] && Number(minor) >= MINIMUM[1]) return undefined
  return `O FluxStack precisa do Bun ${MINIMUM.join('.')} ou mais novo, e este é o ${version}.\nAtualize:  bun upgrade`
}
