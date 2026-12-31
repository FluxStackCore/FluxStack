/** O que fazer em cada erro comum. A mensagem original continua na tela, para poder ser pesquisada. */

export interface HintContext {
  /** O arquivo onde o erro aconteceu, se for do projeto. */
  file?: string | undefined
  source?: string | undefined
}

/** O React do servidor não tem contexto, hooks de estado nem componente de classe: quem os usa só roda no navegador. */
export const BROWSER_ONLY =
  /^(?:\(0, ?)?(?:[\w$]+\.)?(createContext|useState|useEffect|useLayoutEffect|useRef|useReducer|useContext|useSyncExternalStore)\)? is not a function|^Class extends value undefined/

type Hint = [pattern: RegExp, hint: (match: RegExpExecArray, context: HintContext) => string | undefined]

/** `next/link` e parecidos, quase sempre pedidos por uma biblioteca. O Bun instala o `next` sozinho se ela o pedir. */
export const NEXT_ONLY =
  "`next/*` só funciona dentro do Next. Se foi uma biblioteca que pediu, veja se ela tem um adaptador para React puro (a nuqs tem: 'nuqs/adapters/react'). " +
  'Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/libraries.md'

const USE_CLIENT =
  "ponha essa parte num componente de tela (app/client/src/live ou components) que comece com 'use client'"

/** `const post = buscar()` sem `await`: o valor é uma promessa, e os campos dela vêm vazios. */
function forgottenAwait(name: string | undefined, source = ''): string | undefined {
  if (!name) return undefined
  const call = new RegExp(`(?:const|let|var)\\s+${name}\\s*=\\s*(?!await\\b|new\\b|use[A-Z])([\\w$.]+)\\(`).exec(
    source,
  )?.[1]
  return call && `se \`${call}()\` é async, falta o \`await\`: const ${name} = await ${call}(...)`
}

const HINTS: Hint[] = [
  [
    /^(window|document|localStorage|sessionStorage|navigator|location) is not defined/,
    ([, name]) =>
      `\`${name}\` só existe no navegador, e este código roda no servidor. Use-o dentro de um useEffect ou de um clique: ${USE_CLIENT}.`,
  ],
  [
    /^Event handlers cannot be passed to Client Component props/,
    () => `um clique precisa rodar no navegador, e a página é montada no servidor: ${USE_CLIENT}.`,
  ],
  [
    /^Functions cannot be passed directly to Client Components/,
    () =>
      "uma função não viaja do servidor para o navegador. Crie-a dentro do componente de tela, ou faça dela uma Server Action, com 'use server' na primeira linha.",
  ],
  [
    /^Only plain objects.*can be passed to Client Components/s,
    () => 'passe só dados simples para a tela: texto, número, data, lista e objeto comum, sem classes.',
  ],
  [
    /^Objects are not valid as a React child \(found: \[object Promise\]\)/,
    () => 'o que está na tela é uma promessa: falta um `await` antes da chamada.',
  ],
  [
    /^Objects are not valid as a React child/,
    () => 'mostre um campo do objeto ({user.name}) ou, para uma lista, use lista.map(...).',
  ],
  [
    /^Element type is invalid.*got: (undefined|object)/s,
    () =>
      'um componente usado aqui não existe. Confira se o nome importado é o mesmo do `export`, e se `export default` é importado sem chaves.',
  ],
  [
    /^Invalid hook call/,
    () => 'hooks só rodam no corpo de um componente ou de outro hook, nunca dentro de if, laço ou função comum.',
  ],
  [
    /(?:undefined|null) is not an object \(evaluating '(?!null|undefined)([\w$]+)/,
    ([, name], { source }) =>
      forgottenAwait(name, source) ??
      `\`${name}\` ou um campo dele está vazio aqui. Confira de onde vem, ou use \`?.\` se puder faltar.`,
  ],
  [
    /^Cannot read properties of (?:undefined|null)|(?:undefined|null) is not an object/,
    () => 'o valor antes do ponto está vazio. Confira de onde ele vem, ou use `?.` se puder faltar.',
  ],
  [
    // Recharts, mapas, editores: criam contexto ou usam hooks ao serem importados, e no servidor o React não os tem.
    BROWSER_ONLY,
    ([, name]) =>
      `${name ? `\`${name}\`` : 'um componente de classe'} só funciona no navegador, e uma biblioteca de tela (gráfico, editor, mapa) foi importada numa página do servidor: ${USE_CLIENT}, e importe a biblioteca ali.`,
  ],
  [
    /^([\w$.]+) is not a function/,
    ([, name], { source }) =>
      forgottenAwait(name?.split('.')[0], source) ?? `confira se \`${name}\` está escrito certo e foi importado.`,
  ],
  [
    /^([\w$]+) is not defined|^Can't find variable: ([\w$]+)/,
    ([, a, b]) => `falta importar ou declarar \`${a ?? b}\`.`,
  ],
  [
    /^Vite: a porta (\d+) já está em uso/,
    ([, port]) =>
      `outro programa usa a porta ${port}, dos arquivos da tela. Pare-o, ou ponha outra em VITE_PORT no .env.`,
  ],
  [
    /^A resposta não é a que o schema promete/,
    () =>
      'a rota devolveu algo diferente do `response` declarado nela. Corrija o retorno ou o schema: a tela confia nele.',
  ],
  [
    /^EADDRINUSE: a porta (\d+)|EADDRINUSE/,
    ([, port]) =>
      `outro programa usa a porta${port ? ` ${port}` : ''}. Pare-o, ou escolha outra: bun run dev --port 4000`,
  ],
  [
    /Unable to connect|ECONNREFUSED|fetch failed|ConnectionRefused/,
    () => 'o serviço chamado não respondeu. Confira se ele está ligado e o endereço no .env.',
  ],
  [
    /^Migração \S+?\/(\S+) (?:falhou|não foi aplicada)/,
    ([, file]) =>
      `corrija app/server/db/migrations/${file} e reinicie o \`bun run dev\`: salvar um .sql não religa o servidor.`,
  ],
  [
    /^Não foi possível conectar ao Postgres/,
    () => 'ligue o banco (`bun run db:up` liga o do docker-compose.dev.yml) ou corrija DATABASE_URL no .env.',
  ],
  [
    // SQLite e Postgres
    /no such table: (\S+)|relation "([^"]+)" does not exist/,
    ([, sqlite, postgres]) =>
      `a tabela ${sqlite ?? postgres} não foi criada no banco. Crie-a num arquivo novo de app/server/db/migrations.`,
  ],
]

export function hintFor(message: string, context: HintContext): string | undefined {
  for (const [pattern, hint] of HINTS) {
    const match = pattern.exec(message)
    if (match) return hint(match, context)
  }
  return undefined
}

/** Avisos das salas (`[LiveRoom] ...`), que não chegam a ser erros. */
export const ROOM_HINTS: [pattern: RegExp, hint: string][] = [
  [
    /join was refused/,
    'a sala recusou a entrada: veja o `onJoin` dela. Na action, confira o resultado antes de usar a sala: ' +
      'const { rejected } = await sala.join()',
  ],
  [/without being a member/, 'entre na sala antes de usá-la: await this.$room(...).join()'],
  [/registered on first use/, 'ponha a classe da sala num arquivo de app/server/live/rooms: ela é registrada sozinha.'],
]

/** O aviso do `@fluxstack/live` ao ligar: componentes com estado e sem `static updatableFields`. */
export const UNDECLARED_FIELDS = /^\[live\] No 'static updatableFields' in: ([\w, ]+)\./

export function undeclaredFieldsNotice(components: { name: string; place: string | undefined }[]): string {
  return [
    'Live Components sem `static updatableFields`: o navegador não grava campo nenhum deles (até a 1.25 gravava todos).',
    ...components.map(({ name, place }) => `  ${name}${place ? `  ${place}` : ''}`),
    "Em cada classe, liste os campos que a tela grava com $field, $set ou initialState: static updatableFields = ['nome'] as const",
    "Nenhum: static updatableFields = []   Todos, como antes: static updatableFields = '*'",
  ].join('\n')
}

/** Recusas dos Live Components, pelo código do erro. */
export const LIVE_HINTS: Record<string, (component: string, name: string, line?: string) => string> = {
  ACTION_NOT_CALLABLE: (component, name) =>
    name === 'setValue'
      ? `${component} define o próprio \`setValue\`, que \`$field\` e \`$set\` chamam: ponha 'setValue' em \`static publicActions\`.`
      : `ponha '${name}' em \`static publicActions\` de ${component}, se o navegador puder chamá-la.`,
  PROPERTY_REJECTED: (component, name, line = `static updatableFields = ['${name}'] as const`) =>
    `o navegador só grava os campos de \`static updatableFields\`. Para ele gravar '${name}', escreva em ${component}: \`${line}\`. Ou mude o valor numa action.`,
  COMPONENT_NOT_FOUND: (component) =>
    `o servidor não conhece ${component}. A classe precisa ser exportada de um arquivo em app/server/live, com \`static componentName = '${component}'\`.`,
  INVALID_PAYLOAD: (component, name) =>
    `confira o que a tela manda e \`static actionSchemas\` ('${name}') em ${component}.`,
}
