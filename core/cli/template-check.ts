import { join } from 'path'
import { existsSync, readFileSync } from 'fs'
import { isJsonObject } from '../utils/json'
import { FLUXSTACK_VERSION } from '../utils/version'

/** `1.27.3` → [1, 27]. */
function lineOf(version: string): [number, number] | undefined {
  const [, major, minor] = /^(\d+)\.(\d+)\./.exec(version) ?? []
  return major && minor ? [Number(major), Number(minor)] : undefined
}

/**
 * O projeto tem duas partes do FluxStack: este pacote e o modelo de que ele partiu (`app/`, `config/`,
 * `vite.config.ts`...), anotado em `"fluxstack": { "template" }` no package.json. O pacote 1.27.x exige o modelo de uma
 * 1.27: por isso uma correção (o terceiro número) não pode depender de mudança no modelo.
 *
 * @returns por que os dois não combinam, com o comando que resolve; `undefined` se combinam, ou se o framework não veio
 *   de um pacote (o repositório do FluxStack)
 */
export function templateProblem(root = process.cwd(), version = FLUXSTACK_VERSION): string | undefined {
  const file = join(root, 'package.json')
  if (!existsSync(file)) return undefined
  const pkg: unknown = JSON.parse(readFileSync(file, 'utf-8'))
  if (!isJsonObject(pkg)) return undefined
  const isPackage = [pkg.dependencies, pkg.devDependencies].some((group) => isJsonObject(group) && 'fluxstack' in group)
  const required = lineOf(version)
  if (!isPackage || !required) return undefined

  const template = isJsonObject(pkg.fluxstack) ? pkg.fluxstack.template : undefined
  const found = typeof template === 'string' ? lineOf(template) : undefined
  if (!found) {
    return [
      `O package.json não diz de que versão são os arquivos do projeto, e o pacote fluxstack ${version} precisa saber.`,
      `Ponha lá a versão com que ele foi criado ou atualizado: "fluxstack": { "template": "${required.join('.')}.0" }`,
    ].join('\n')
  }
  const difference = required[0] - found[0] || required[1] - found[1]
  if (difference === 0) return undefined
  const title = `O pacote fluxstack instalado é o ${version}, e os arquivos deste projeto são da ${template}: não funcionam juntos.`
  const range = `~${found.join('.')}.0`
  return difference > 0
    ? [
        title,
        `Para levar o projeto à ${version}, com tudo no Git:  bunx create-fluxstack@${version} upgrade`,
        `Para continuar na ${found.join('.')}:  bun add fluxstack@${range}`,
      ].join('\n')
    : [title, `Instale o pacote da versão do projeto:  bun add fluxstack@${range}`].join('\n')
}
