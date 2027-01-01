/**
 * A tela de erro do `bun run dev`: mostra o arquivo original e o que fazer, e some sozinha quando o arquivo é
 * corrigido. As páginas são escritas numa pasta só deste servidor (E2E_SERVERS.dev).
 */
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { DEV_PAGES_DIR } from '../../../playwright.config'

test.describe.configure({ mode: 'serial' })

const overlay = (page: Page) => page.locator('fluxstack-dev-error')

/** Cada teste tem a sua página: apagar e recriar a mesma em seguida, o Vite entende como edição. */
const files = new Set<string>()
function put(file: string, code: string): void {
  files.add(file)
  writeFileSync(join(DEV_PAGES_DIR, file), code)
}
test.afterAll(() => {
  for (const file of files) rmSync(join(DEV_PAGES_DIR, file), { force: true })
})

/** Abre a página depois que o servidor viu o arquivo. */
async function open(page: Page, path: string): Promise<void> {
  await expect.poll(async () => (await page.request.get(path)).status()).not.toBe(404)
  await page.goto(path)
}

const OK = `export default function Pagina() {\n  return <h1>corrigida</h1>\n}\n`

test('erro de render: linha do arquivo original, o que fazer, e some ao corrigir', async ({ page }) => {
  put(
    'render.tsx',
    `interface Post {\n  titulo: string\n}\n\nasync function buscar(): Promise<Post> {\n  return { titulo: 'oi' }\n}\n\n` +
      `export default async function Pagina() {\n  const post = buscar() as unknown as Post\n  return <h1>{post.titulo.toUpperCase()}</h1>\n}\n`,
  )
  await open(page, '/render')
  await expect(overlay(page)).toContainText('post.titulo.toUpperCase')
  await expect(overlay(page)).toContainText('render.tsx:11:')
  await expect(overlay(page).locator('.hit')).toContainText('return <h1>{post.titulo.toUpperCase()}</h1>')
  await expect(overlay(page)).toContainText('const post = await buscar(...)')
  await expect(overlay(page).locator('details')).toContainText('do framework e de bibliotecas')

  put('render.tsx', OK)
  await expect(page.getByRole('heading', { name: 'corrigida' })).toBeVisible()
  await expect(overlay(page)).toHaveCount(0)
})

test('erro de compilação, sem página nenhuma para mostrar: some ao corrigir', async ({ page }) => {
  put('compila.tsx', `import { x } from './nao-existe'\n${OK}console.log(x)\n`)
  await open(page, '/compila')
  await expect(overlay(page)).toContainText("O arquivo './nao-existe' não existe")
  await expect(overlay(page)).toContainText('compila.tsx:1:19')

  put('compila.tsx', OK)
  await expect(page.getByRole('heading', { name: 'corrigida' })).toBeVisible()
  await expect(overlay(page)).toHaveCount(0)
})

test('arquivo importado antes de existir: criá-lo conserta a página, sem salvar de novo quem o importa', async ({
  page,
}) => {
  put('futuro.tsx', `import { Titulo } from './_futuro'\nexport default function Pagina() {\n  return <Titulo />\n}\n`)
  await open(page, '/futuro')
  await expect(overlay(page)).toContainText("O arquivo './_futuro' não existe")

  put('_futuro.tsx', `export function Titulo() {\n  return <h1>chegou</h1>\n}\n`)
  await expect(page.getByRole('heading', { name: 'chegou' })).toBeVisible()
  await expect(overlay(page)).toHaveCount(0)
})

test('hidratação: diz o que veio do servidor e o que o navegador montou', async ({ page }) => {
  put(
    '_hidrata.tsx',
    `'use client'\nexport function Tela() {\n  return <p>{typeof window === 'undefined' ? 'da-madrugada' : 'da-tarde'}</p>\n}\n`,
  )
  put('hidrata.tsx', `import { Tela } from './_hidrata'\nexport default function Pagina() {\n  return <Tela />\n}\n`)
  await open(page, '/hidrata')
  await expect(overlay(page).locator('.out')).toContainText('da-madrugada')
  await expect(overlay(page).locator('.in')).toContainText('da-tarde')
  await expect(overlay(page)).toContainText('_hidrata.tsx:2:')
})

test('erro num clique: fecha com Esc, volta pelo botão do canto e abre no editor', async ({ page }) => {
  put(
    '_clique.tsx',
    `'use client'\nexport function Tela() {\n  const apagar = () => {\n    throw new Error('nada para apagar')\n  }\n  return <button onClick={apagar}>Apagar</button>\n}\n`,
  )
  put('clique.tsx', `import { Tela } from './_clique'\nexport default function Pagina() {\n  return <Tela />\n}\n`)
  await open(page, '/clique')
  // Antes de a página hidratar, o clique não faz nada.
  await expect(async () => {
    await page.getByRole('button', { name: 'Apagar' }).click({ timeout: 1000 })
    await expect(overlay(page)).toContainText('nada para apagar', { timeout: 1000 })
  }).toPass()
  await expect(overlay(page)).toContainText('_clique.tsx:4:')

  await page.keyboard.press('Escape')
  await expect(overlay(page).locator('.card')).toHaveCount(0)
  await overlay(page).getByRole('button', { name: '1 erro' }).click()

  const opened = page.waitForRequest(/@fluxstack\/editor\?file=/)
  await page.route(/@fluxstack\/editor/, (route) => route.fulfill({ status: 204 }))
  await overlay(page).getByRole('button', { name: 'Abrir no editor' }).click()
  expect(decodeURIComponent((await opened).url())).toMatch(/_clique\.tsx:4:\d+$/)
})

test('Server Action que lança aparece com a linha dela', async ({ page }) => {
  put(
    'acao.tsx',
    `async function salvar() {\n  'use server'\n  throw new Error('estoque esgotado')\n}\n\nexport default function Pagina() {\n` +
      `  return (\n    <form action={salvar}>\n      <button>Salvar</button>\n    </form>\n  )\n}\n`,
  )
  await open(page, '/acao')
  await page.waitForFunction(() => '__rscRouter' in window)
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect(overlay(page)).toContainText('estoque esgotado')
  await expect(overlay(page)).toContainText('acao.tsx:3:')
})

test('quem não está nesta máquina recebe só o aviso', async ({ request }) => {
  put('rede.tsx', `export default function Pagina() {\n  throw new Error('senha-do-banco')\n}\n`)
  await expect.poll(async () => (await request.get('/rede')).status()).toBe(500)
  const mine = await request.get('/rede')
  expect(mine.status()).toBe(500)
  expect(await mine.text()).toContain('senha-do-banco')

  const theirs = await request.get('/rede', { headers: { 'x-forwarded-for': '203.0.113.9' } })
  expect(theirs.status()).toBe(500)
  expect(await theirs.text()).toBe('Erro interno do servidor')
  const editor = await request.get('/@fluxstack/editor?file=x.ts', { headers: { 'x-forwarded-for': '203.0.113.9' } })
  expect(editor.status()).toBe(403)
})

test('página que não compila não derruba as outras', async ({ page }) => {
  put('solta.tsx', `export default function Pagina() {\n  return <h1>Oi</div>\n}\n`)
  await expect.poll(async () => (await page.request.get('/solta')).status()).toBe(500)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'dev' })).toBeVisible()
  expect((await page.request.get('/')).status()).toBe(200)
  await page.goto('/solta')
  await expect(overlay(page)).toContainText('solta.tsx:2:')
})

test('erro escrito com a página aberta aparece sem recarregar', async ({ page }) => {
  put('aberta.tsx', OK)
  await open(page, '/aberta')
  await expect(page.getByRole('heading', { name: 'corrigida' })).toBeVisible()
  await page.waitForFunction(() => '__rscRouter' in window)
  put('aberta.tsx', `export default function Pagina() {\n  return <h1>Oi</div>\n}\n`)
  await expect(overlay(page)).toContainText('aberta.tsx:2:')
  put('aberta.tsx', OK)
  await expect(overlay(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'corrigida' })).toBeVisible()
})

// Abaixo de uns 50 ms, o vigia de arquivos do Vite junta dois salvamentos num só no Linux.
for (const wait of [100, 300, 3000]) {
  test(`edição certa, errada e certa, com ${wait} ms entre elas: a aba acompanha todas`, async ({ page }) => {
    const file = `seguida-${wait}.tsx`
    const saying = (text: string) => `export default function Pagina() {\n  return <h1>${text}</h1>\n}\n`
    const shows = (text: string) => expect(page.getByRole('heading', { name: text })).toBeVisible()
    put(file, saying('primeira'))
    await open(page, `/seguida-${wait}`)
    await page.waitForFunction(() => '__rscRouter' in window)

    for (const round of ['um', 'dois']) {
      put(file, saying(`certa ${round}`))
      await shows(`certa ${round}`)
      await page.waitForTimeout(wait)
      put(file, `export default function Pagina() {\n  return <h1>Oi</div>\n}\n`)
      await expect(overlay(page)).toContainText(`${file}:2:`)
      await page.waitForTimeout(wait)
    }
    put(file, saying('consertada'))
    await shows('consertada')
    await expect(overlay(page)).toHaveCount(0)
  })
}

test('extensão do navegador que mexe no <html> e no <body> não é erro do projeto; diferença de verdade continua sendo', async ({
  page,
}) => {
  // Como a LanguageTool e a Grammarly: o atributo entra antes de o React ligar.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      document.documentElement?.setAttribute('data-lt-installed', 'true')
      document.body?.setAttribute('data-gr-ext-installed', '')
    }).observe(document, { childList: true, subtree: true })
  })
  const complaints: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('hydration-mismatch')) complaints.push(message.text())
  })
  put('extensao.tsx', OK)
  put('relogio.tsx', `import { Lado } from './Lado'\nexport default function Pagina() {\n  return <Lado />\n}\n`)
  put(
    'Lado.tsx',
    `'use client'\nexport function Lado() {\n  return <p title={typeof window === 'undefined' ? 'servidor' : 'navegador'}>lado</p>\n}\n`,
  )
  await open(page, '/extensao')
  await expect(page.locator('html')).toHaveAttribute('data-lt-installed', 'true')
  await expect(page.locator('body')).toHaveAttribute('data-gr-ext-installed', '')
  await page.waitForFunction(() => '__rscRouter' in window)
  await page.waitForTimeout(1000)
  expect(complaints).toEqual([])
  await expect(overlay(page)).toHaveCount(0)

  await open(page, '/relogio')
  await expect(overlay(page)).toContainText('A tela do navegador saiu diferente do HTML do servidor')
  await expect(overlay(page)).toContainText('servidor')
})
