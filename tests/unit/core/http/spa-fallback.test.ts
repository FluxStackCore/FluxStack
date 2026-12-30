// Modo SPA em produção: o que recebe o index.html e o que é 404.
import { afterAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createStaticFallback } from '@core/plugins/built-in/vite'

vi.stubGlobal('Bun', { file: (path: string) => Object.assign(new Blob([path]), { name: path }) })
const dir = mkdtempSync(join(tmpdir(), 'flux-spa-'))
writeFileSync(join(dir, 'index.html'), '<div id="root"></div>')
writeFileSync(join(dir, 'favicon.svg'), '<svg/>')
afterAll(() => {
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})
const serve = createStaticFallback(dir)
const get = async (path: string, accept = '*/*') => {
  const request = new Request(`http://localhost${path}`, { headers: { accept } })
  return (await serve({ request })?.text())?.replace(/^.*[\\/]/, '')
}

describe('SPA', () => {
  it('endereço de página recebe o index.html, mesmo que a página não exista', async () => {
    for (const path of ['/', '/counter', '/nao-existe', '/apicultura', '/pre%C3%A7os'])
      expect(await get(path)).toBe('index.html')
    expect(await get('/favicon.svg')).toBe('favicon.svg')
  })
  it('rota da API e arquivo que não existem são 404', async () => {
    for (const path of ['/api/nada', '/assets/antigo-12345678.js', '/robots.txt'])
      await expect(get(path)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(get('/assets/antigo-12345678.js', 'text/html')).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
  it('`/tags/next.js` aberto pelo navegador é do app', async () => {
    expect(await get('/tags/next.js', 'text/html,*/*')).toBe('index.html')
  })
})
