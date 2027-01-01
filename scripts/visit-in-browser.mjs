// A página num navegador: sem erro no console, com o CSS, e com o Live Component respondendo ao clique.
// Uso: node scripts/visit-in-browser.mjs <endereço> [--counter] [--one-copy] [--entry]
//
// À parte do check-project.ts, e no Node: no Windows, com o Playwright dentro do processo do Bun (1.4.0), os comandos
// que o ensaio roda depois falham de vez em quando com `UV_EBADF`, ou param para sempre.
import { chromium } from '@playwright/test'

const [url = '', ...flags] = process.argv.slice(2)
const counter = flags.includes('--counter')

/** O Chromium do Playwright ou, sem ele, o Chrome ou o Edge da máquina: as do CI já trazem um. */
async function openBrowser() {
  const problems = []
  for (const channel of [undefined, 'chrome', 'msedge']) {
    try {
      return await chromium.launch(channel ? { channel } : {})
    } catch (error) {
      problems.push(String(error).split('\n')[0])
    }
  }
  throw new Error(`nenhum navegador abriu (bunx playwright install chromium):\n${problems.join('\n')}`)
}

const browser = await openBrowser()
try {
  const tab = await browser.newPage()
  const errors = []
  tab.on('pageerror', (error) => errors.push(error.message))
  tab.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${message.text()} ${message.location().url}`)
  })
  const loaded = []
  tab.on('request', (request) => loaded.push(request.url()))
  await tab.goto(url, { timeout: 60_000 })
  await tab.locator('h1').first().waitFor()
  if (counter) {
    const more = tab.getByRole('button', { name: 'Aumentar' })
    const number = tab.locator('span.tabular-nums')
    await tab.locator('button[aria-label="Aumentar"]:enabled').waitFor({ timeout: 30_000 })
    const color = await more.evaluate((button) => getComputedStyle(button).backgroundColor)
    if (color === 'rgba(0, 0, 0, 0)') throw new Error('o botão do contador veio sem o CSS')
    const before = Number(await number.innerText())
    await more.click()
    await tab.getByText(String(before + 1), { exact: true }).waitFor({ timeout: 15_000 })
  }
  // No dev, com o framework em node_modules, o Vite pode dar dois endereços ao mesmo arquivo: seriam dois contextos
  // do React, e `usePathname()` ficaria vazio sem nenhum erro.
  const own = [...new Set(loaded)].filter((address) => address.includes('/fluxstack/client/') && !address.includes('/@id/'))
  const files = own.map((address) => new URL(address).pathname)
  const twice = files.filter((file, i) => files.indexOf(file) !== i)
  if (flags.includes('--one-copy') && twice.length > 0) throw new Error(`o navegador carregou duas vezes: ${twice.join(', ')}`)
  if (flags.includes('--entry') && !files.some((file) => file.endsWith('/entry.browser.tsx')))
    throw new Error('a entrada não veio do pacote')
  if (errors.length > 0) throw new Error(`erros no navegador:\n${errors.join('\n')}`)
} finally {
  await browser.close()
}
