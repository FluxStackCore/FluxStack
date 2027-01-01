// Com o framework em node_modules, a linha do log tem de continuar dizendo qual arquivo dele escreveu. Quem acha o
// arquivo pulava tudo o que está em node_modules: o log do framework ia para a conta de quem o chamou, ou de ninguém
// (`[unknown]`), e o terminal do dev o mostrava como se fosse do projeto (FluxStackCore/FluxStack#116).
import { execFileSync } from 'child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterAll, expect, it } from 'vitest'

const project = mkdtempSync(join(tmpdir(), 'fluxstack-quem-chamou-'))
afterAll(() => rmSync(project, { recursive: true, force: true }))

function write(path: string, content: string): void {
  mkdirSync(dirname(join(project, path)), { recursive: true })
  writeFileSync(join(project, path), content)
}

it('arquivo do framework em node_modules conta como quem chamou; o de outra biblioteca, não', () => {
  const framework = 'node_modules/fluxstack'
  write('package.json', '{ "type": "module" }')
  mkdirSync(join(project, framework, 'utils/logger'), { recursive: true })
  copyFileSync('core/utils/logger/stack-trace.ts', join(project, framework, 'utils/logger/stack-trace.ts'))
  // Como core/utils/logger/index.ts: quem chama o log está dois níveis acima do getCallerInfo().
  // `+ ''`: uma chamada que é a última coisa da função sai da pilha no Bun, e o arquivo dela sumiria.
  write(
    `${framework}/utils/logger/index.ts`,
    "import { getCallerInfo } from './stack-trace'\nconst write = () => getCallerInfo().file + ''\nexport const info = () => write() + ''\n",
  )
  write(
    `${framework}/framework/server.ts`,
    [
      "import { info } from '../utils/logger/index'",
      "export const start = () => info() + ''",
      "export const runHook = (hook: (log: () => string) => string) => hook(info) + ''",
    ].join('\n'),
  )
  write('node_modules/um-plugin/index.ts', "export const hook = (log: () => string) => log() + ''\n")
  write(
    'app/server.ts',
    [
      "import { runHook, start } from '../node_modules/fluxstack/framework/server'",
      "import { info } from '../node_modules/fluxstack/utils/logger/index'",
      "import { hook } from '../node_modules/um-plugin/index'",
      'console.log(JSON.stringify({ framework: start(), plugin: runHook(hook), app: info() }))',
    ].join('\n'),
  )
  const output = execFileSync('bun', ['app/server.ts'], { cwd: project, encoding: 'utf-8' })
  expect(JSON.parse(output.replaceAll('\\\\', '/'))).toEqual({
    framework: 'node_modules/fluxstack/framework/server.ts',
    // Como com o core no projeto: o log de um plugin do npm fica com o arquivo do framework que o chamou.
    plugin: 'node_modules/fluxstack/framework/server.ts',
    app: 'app/server.ts',
  })
})
