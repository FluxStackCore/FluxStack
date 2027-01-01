/**
 * Um arquivo do framework, a partir da pasta dele: `config/index.ts`, para `core/config/index.ts` (copiado no projeto)
 * e para `node_modules/fluxstack/config/index.ts` (o pacote). `undefined` para qualquer outro arquivo, também os das
 * bibliotecas dentro do pacote.
 *
 * @param path a partir da raiz do projeto, com `/`. Um monorepo pode ter o pacote numa `node_modules` mais acima.
 */
export const frameworkPath = (path: string): string | undefined =>
  /^(?:core|(?:.*\/)?node_modules\/fluxstack)\/(?!(?:.*\/)?node_modules\/)(.*)$/.exec(path)?.[1]
