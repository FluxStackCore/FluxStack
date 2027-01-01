#!/usr/bin/env bun
/**
 * As bibliotecas do guia (LLMD/resources/libraries.md) ainda funcionam? Num projeto recém-criado, instala as versões de
 * hoje, escreve uma página para cada uma e confere tipos, build e um clique no navegador, no dev e em produção.
 *
 *   bunx create-fluxstack@latest app && bun scripts/check-libraries.ts app
 *
 * Fora dos testes de todo commit: depende de versões que mudam sem a gente mexer em nada. Se falhar, conserte aqui e no
 * guia, onde está a versão testada.
 */
import { chromium } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync } from 'fs'
import { dirname, join, resolve } from 'path'

const PACKAGES = [
  '@mui/material',
  '@emotion/react',
  '@emotion/styled',
  '@mantine/core',
  '@mantine/hooks',
  '@tanstack/react-query',
  'recharts',
  'axios',
]

/** Tela com um botão que muda o próprio texto: prova que hidratou e que o contexto da página chegou nela. */
const button = (imports: string, tag = 'Button') => `'use client'
import { useState } from 'react'
${imports}

export function Tela() {
  const [done, setDone] = useState(false)
  return <${tag} onClick={() => setDone(true)}>{done ? 'funcionou' : 'testar'}</${tag}>
}
`

/** Nome → [página, tela]. Como manda o guia de cada uma: provider na página, componentes na tela. */
const CASES: Record<string, [page: string, screen: string]> = {
  shadcn: [
    `import { Button } from '@client/src/components/ui/button'
import { Tela } from '../../components/check/shadcn'

export default () => <main><Button variant="secondary">na página</Button><Tela /></main>`,
    button(`import { Button } from '@client/src/components/ui/button'`),
  ],
  mui: [
    `import CssBaseline from '@mui/material/CssBaseline'
import { ThemeProvider } from '@mui/material/styles'
import { Tela, theme } from '../../components/check/mui'

export default () => <main><ThemeProvider theme={theme}><CssBaseline /><Tela /></ThemeProvider></main>`,
    `${button(`import Button from '@mui/material/Button'
import { createTheme } from '@mui/material/styles'`)}
export const theme = createTheme({ palette: { primary: { main: '#663399' } } })
`,
  ],
  mantine: [
    `import '@mantine/core/styles.css'
import { MantineProvider } from '@mantine/core'
import { Tela } from '../../components/check/mantine'

export default () => <main><MantineProvider><Tela /></MantineProvider></main>`,
    button(`import { Button } from '@mantine/core'`),
  ],
  query: [
    `import { dehydrate, HydrationBoundary, QueryClient } from '@tanstack/react-query'
import { Provedor, Tela } from '../../components/check/query'

export default async function Pagina() {
  const client = new QueryClient()
  await client.prefetchQuery({ queryKey: ['texto'], queryFn: async () => 'testar' })
  return <main><Provedor><HydrationBoundary state={dehydrate(client)}><Tela /></HydrationBoundary></Provedor></main>
}`,
    `'use client'
import { useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function Provedor({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } }))
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

export function Tela() {
  const client = useQueryClient()
  const { data } = useQuery({ queryKey: ['texto'], queryFn: async () => 'veio do navegador' })
  const { mutate } = useMutation({
    mutationFn: async () => 'funcionou',
    onSuccess: (text) => client.setQueryData(['texto'], text),
  })
  return <button onClick={() => mutate()}>{data}</button>
}
`,
  ],
  recharts: [
    `import { Tela } from '../../components/check/recharts'

export default () => <main><Tela /></main>`,
    `'use client'
import { useState } from 'react'
import { Bar, BarChart, XAxis } from 'recharts'

export function Tela() {
  const [data, setData] = useState([{ mes: 'jan', total: 3 }])
  return (
    <>
      <button onClick={() => setData([...data, { mes: 'fev', total: 5 }])}>{data[1] ? 'funcionou' : 'testar'}</button>
      <BarChart width={300} height={150} data={data}><XAxis dataKey="mes" /><Bar dataKey="total" /></BarChart>
    </>
  )
}
`,
  ],
  // Sair sem ter entrado: 401 é a resposta da rota, e 400 seria o CSRF recusando.
  axios: [
    `import { Tela } from '../../components/check/axios'

export default () => <main><Tela /></main>`,
    `'use client'
import axios from 'axios'
import { useState } from 'react'

const guardado = globalThis.fetch

export function Tela() {
  const [text, setText] = useState('testar')
  const enviar = async () => {
    const { status } = await axios.post('/api/auth/logout', null, { validateStatus: () => true })
    const response = await guardado('/api/auth/logout', { method: 'POST' })
    setText(status !== 400 && response.status !== 400 ? 'funcionou' : \`axios \${status}, fetch \${response.status}\`)
  }
  return <button onClick={enviar}>{text}</button>
}
`,
  ],
}

/** O botão destas vem pintado: sem cor de fundo, o CSS não chegou. O do MUI, sem `variant`, é transparente. */
const PAINTED = ['shadcn', 'mantine']

const project = resolve(process.argv[2] ?? '.')
const port = Number(process.env.PORT ?? 3000)
const base = `http://localhost:${port}`

async function run(...cmd: string[]): Promise<void> {
  console.log(`$ ${cmd.join(' ')}`)
  const code = await Bun.spawn(cmd, { cwd: project, stdout: 'inherit', stderr: 'inherit' }).exited
  if (code !== 0) throw new Error(`${cmd.join(' ')} saiu com ${code}`)
}

/** No Windows, parar só o processo deixaria os filhos dele na porta. */
async function stop(server: Bun.Subprocess): Promise<void> {
  if (process.platform === 'win32') await Bun.$`taskkill /PID ${server.pid} /T /F`.quiet().nothrow()
  else server.kill()
  await server.exited
}

/** Abre cada página num navegador novo. Devolve o que deu errado. */
async function visit(mode: string, cmd: string[], env: Record<string, string>): Promise<string[]> {
  const server = Bun.spawn(cmd, {
    cwd: project,
    env: { ...process.env, PORT: String(port), VITE_PORT: String(port + 1), SECURITY_CHECK: 'false', ...env },
    stdout: 'ignore',
    stderr: 'inherit',
  })
  const problems: string[] = []
  const browser = await chromium.launch()
  try {
    for (let i = 0; i < 120; i++) {
      if ((await fetch(`${base}/api/health`).catch(() => null))?.ok) break
      await Bun.sleep(500)
    }
    for (const name of Object.keys(CASES)) {
      const page = await browser.newPage()
      const errors: string[] = []
      let loads = 0
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        // O 401 da rota de sair é esperado.
        if (message.type() === 'error' && !message.text().includes('status of 401')) errors.push(message.text())
      })
      page.on('load', () => loads++)
      try {
        await page.goto(`${base}/check/${name}`, { waitUntil: 'networkidle', timeout: 120_000 })
        const button = page.getByRole('button', { name: 'testar' })
        const color = await button.evaluate((element) => getComputedStyle(element).backgroundColor)
        if (PAINTED.includes(name) && color === 'rgba(0, 0, 0, 0)') errors.push('o botão está sem estilo')
        await button.click()
        await page.getByRole('button', { name: 'funcionou' }).waitFor({ timeout: 10_000 })
        if (loads > 1) errors.push('a página recarregou sozinha')
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error))
      }
      console.log(`${errors.length === 0 ? '✓' : '✗'} ${mode} ${name}`)
      problems.push(...errors.map((error) => `${mode} ${name}: ${error.slice(0, 500)}`))
      await page.close()
    }
  } finally {
    await browser.close()
    await stop(server)
  }
  return problems
}

await run('bun', 'add', ...PACKAGES)
await run('bunx', 'shadcn@latest', 'add', 'index', 'button', '--yes')
const source = join(project, 'app/client/src')
for (const [name, [page, screen]] of Object.entries(CASES)) {
  for (const [file, code] of [
    [`pages/check/${name}.tsx`, `export const nav = false\n${page}\n`],
    [`components/check/${name}.tsx`, screen],
  ] as const) {
    mkdirSync(dirname(join(source, file)), { recursive: true })
    writeFileSync(join(source, file), code)
  }
}

rmSync(join(project, 'node_modules/.vite'), { recursive: true, force: true })
const problems = await visit('dev', ['bun', 'run', 'node_modules/fluxstack/cli/index.ts', 'dev'], {})
await run('bun', 'run', 'build')
problems.push(...(await visit('produção', ['bun', 'dist/index.js'], { NODE_ENV: 'production', CORS_ORIGINS: base })))

if (problems.length > 0) {
  console.error(`\n${problems.join('\n')}`)
  process.exit(1)
}
console.log('\nTodas funcionam.')
process.exit(0)
