import { describe, expect, it } from 'vitest'
import { joinInserts } from '@core/templates/upgrade-join'

const conflict = (mine: string, base: string, theirs: string) =>
  `antes\n<<<<<<< ours\n${mine}||||||| base\n${base}=======\n${theirs}>>>>>>> theirs\ndepois\n`
const join = (mine: string, base: string, theirs: string) =>
  joinInserts(conflict(mine, base, theirs))
    ?.replace(/^antes\n/, '')
    .replace(/depois\n$/, '')

const HOOKS = "import { pluginClientHooks } from '@core/server/plugin-client-hooks'\n"
const ROUTE = "import { recadosRoutes } from './recados.routes'\n"

describe('joinInserts: a linha do dono ao lado da que a versão nova trocou ou tirou', () => {
  it('a linha saiu do modelo: fica só a do dono, esteja antes, depois ou no meio', () => {
    expect(join(ROUTE + HOOKS, HOOKS, '')).toBe(ROUTE)
    expect(join(HOOKS + ROUTE, HOOKS, '')).toBe(ROUTE)
    expect(join(`${HOOKS}${ROUTE}${HOOKS}`, HOOKS + HOOKS, '')).toBe(ROUTE)
  })

  it('a linha mudou: fica a nova, com as do dono na ordem em que estavam', () => {
    const next = '  .use(swaggerPlugin.with({\n    intro,\n  }))\n'
    expect(join('  .use(antes)\n  .use(swaggerPlugin)\n  .use(depois)\n', '  .use(swaggerPlugin)\n', next)).toBe(
      `  .use(antes)\n${next}  .use(depois)\n`,
    )
  })

  it('os dois acrescentaram no mesmo lugar: ficam os dois, sem repetir a linha igual', () => {
    expect(join(ROUTE, '', HOOKS)).toBe(ROUTE + HOOKS)
    expect(join(ROUTE + HOOKS, '', HOOKS)).toBe(ROUTE + HOOKS)
  })

  it('item de lista numa linha só', () => {
    const [plugins, recados] = ["  { name: 'Plugins' },\n", "  { name: 'Recados', description: 'x' },\n"]
    expect(join(plugins + recados, plugins, '')).toBe(recados)
  })

  it.each([
    [
      'o dono mudou a linha que a versão nova mudou',
      '  .use(swagger({ meu }))\n',
      '  .use(swagger)\n',
      '  .use(novo)\n',
    ],
    ['o dono mudou a linha que saiu', "import { x } from './meu'\n", HOOKS, ''],
    ['o que o dono acrescentou é pedaço de algo maior', `${HOOKS}  if (x) {\n`, HOOKS, ''],
    ['o item do dono veio sem a vírgula', "  { name: 'A' },\n  { name: 'B' }\n", "  { name: 'A' },\n", ''],
  ])('%s: continua conflito', (_caso, mine, base, theirs) => {
    expect(join(mine, base, theirs)).toBeUndefined()
  })

  it('um conflito que pede escolha deixa o arquivo inteiro para o dono', () => {
    const both = conflict(HOOKS + ROUTE, HOOKS, '') + conflict('meu()\n', 'modelo()\n', 'novo()\n')
    expect(joinInserts(both)).toBeUndefined()
    expect(joinInserts('sem conflito\n')).toBeUndefined()
  })
})
