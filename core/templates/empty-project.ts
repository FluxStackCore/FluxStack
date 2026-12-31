/**
 * `--empty`: o projeto novo sem os exemplos. O que fica é a página inicial, a moldura (`_layout.tsx` e `SiteHeader`),
 * o login pela API e as rotas de saúde.
 *
 * Os arquivos que citam os exemplos são os do modelo com essas linhas a menos, e não cópias: o que mudar no resto
 * deles chega também aqui. Se um trecho não existir mais, a criação falha, e o teste avisa antes de publicar.
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'

const CLIENT = 'app/client/src'
const COMPONENTS = `${CLIENT}/components`

/** Exemplo novo fora de `pages/` e das pastas daqui: ponha-o nesta lista. */
const EXAMPLES = [
  `${CLIENT}/live`,
  'app/server/live',
  'app/server/controllers',
  'app/server/routes/users.routes.ts',
  'app/server/routes/room.routes.ts',
  'app/shared/types',
  'app/shared/chat-rooms.ts',
  // O cabeçalho do modo SPA, com o seletor de cores, e as peças das demos.
  ...['AppLayout.tsx', 'BackButton.tsx', 'ColorWheel.tsx', 'DemoPage.tsx', 'Modal.tsx', 'ThemePicker.tsx'].map(
    (name) => `${COMPONENTS}/${name}`,
  ),
  ...['UserMenu.tsx', 'Welcome.tsx', 'colorHarmony.ts'].map((name) => `${COMPONENTS}/${name}`),
  `${CLIENT}/assets/fluxstack-static.svg`,
  `${CLIENT}/config`,
  `${CLIENT}/hooks/useTabName.ts`,
  `${CLIENT}/hooks/useThemeClock.ts`,
  `${CLIENT}/lib/live-errors.ts`,
  `${CLIENT}/lib/theme-clock.ts`,
  // Quem cria a partir do repositório traz as listas do último dev, que importam os exemplos.
  'core/server/live/auto-generated-components.ts',
  'core/server/live/auto-generated-rooms.ts',
]

/** Das páginas, só a moldura fica. */
const KEPT_PAGES = new Set(['_layout.tsx'])

const homePage = (title: string) => `// Página inicial (/).
export const nav = 'Início'

export default function HomePage() {
  return (
    <section className="mx-auto max-w-3xl px-4 py-16 text-gray-300">
      <h1 className="text-3xl font-semibold text-white">${title}</h1>
      <p className="mt-4">
        Esta página está em <code>app/client/src/pages/index.tsx</code>.
      </p>
    </section>
  )
}
`

const CUTS: Record<string, [RegExp, string][]> = {
  [`${CLIENT}/App.tsx`]: [
    [/^import .* from '\.\/(live|components|pages|lib\/eden-api).*'\n/gm, ''],
    [/^import \{ useState, (.*) from 'react'\n/m, "import { $1 from 'react'\n"],
    [/^(import \{ LiveConnection \}.*\n)\n*/m, "$1import HomePage from './pages/index'\n\n"],
    [
      /^function AppContent\(\) \{[\s\S]*?^\}\n/m,
      `function AppContent() {
  return (
    <main>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </main>
  )
}
`,
    ],
  ],
  'app/server/routes/index.ts': [
    [/^import .* from '\.\/(users|room)\.routes'\n/gm, ''],
    [/^ *\.use\((users|room)Routes\)\n/gm, ''],
  ],
  'config/system/swagger.config.ts': [[/^ {2}\{ name: 'Users'.*\n {2}\{\n {4}name: 'Rooms',\n[\s\S]*?^ {2}\},\n/m, '']],
  // O menu do usuário leva à tela de entrar, que é um exemplo.
  [`${COMPONENTS}/SiteHeader.tsx`]: [
    [/^import \{ UserMenu \}.*\n/m, ''],
    [/^ *<UserMenu .*\n/m, ''],
    [/(href="\/swagger" external className=")/, '$1ml-auto '],
  ],
}

function cut(path: string, changes: [RegExp, string][]): void {
  let text = readFileSync(path, 'utf-8').replaceAll('\r\n', '\n')
  for (const [found, replacement] of changes) {
    const before = text
    text = text.replace(found, replacement)
    if (text === before) throw new Error(`--empty: ${path} mudou, e não achei ${found}`)
  }
  writeFileSync(path, text)
}

export function removeExamples(projectPath: string, title: string): void {
  for (const path of EXAMPLES) rmSync(join(projectPath, path), { recursive: true, force: true })
  const pages = join(projectPath, CLIENT, 'pages')
  for (const name of readdirSync(pages)) {
    if (!KEPT_PAGES.has(name)) rmSync(join(pages, name), { recursive: true })
  }
  writeFileSync(join(pages, 'index.tsx'), homePage(title))
  for (const [path, changes] of Object.entries(CUTS)) cut(join(projectPath, path), changes)

  // O dev vigia esta pasta: sem ela, o primeiro `make:live` só apareceria ao religar. O Git não guarda pasta vazia.
  const live = join(projectPath, 'app/server/live')
  mkdirSync(live, { recursive: true })
  writeFileSync(join(live, '.gitkeep'), '')
}

/** Tira do texto as indicações de exemplo: `Exemplo em \`pages/blog/\``, `(exemplo em \`tests/blog.test.ts\`)`. */
export function withoutExampleLinks(text: string): string {
  return text.replace(/[ ;]*\(?exemplos? em `(?:pages|tests)\/[^`]*`(?: e `[^`]*`)?\)?/gi, '')
}
