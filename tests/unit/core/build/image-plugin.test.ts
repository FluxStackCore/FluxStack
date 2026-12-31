// @vitest-environment node
// `?image`: medidas sempre; larguras menores só no build e com o sharp instalado.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { build } from 'vite'
import { imagePlugin, type Sharp } from '@core/build/image-plugin'
import { imageSize } from '@core/build/image-size'

const bytes = (hex: string) => Buffer.from(hex.replaceAll(' ', '').padEnd(80, '0'), 'hex')
/** PNG de 2000 × 1000: só o começo, que é o que se lê. */
const PNG = bytes('89504e470d0a1a0a 0000000d 49484452 000007d0 000003e8')

it.each([
  ['PNG', PNG, 2000, 1000],
  ['GIF', bytes('474946383961 2003 5802'), 800, 600],
  ['JPEG', bytes('ffd8 ffe0 0004 0000 ffc0 0011 08 0258 0320'), 800, 600],
  ['WebP VP8', bytes('52494646 00000000 57454250 56503820 00000000 000000 9d012a 2003 5802'), 800, 600],
  ['WebP VP8L', bytes('52494646 00000000 57454250 5650384c 00000000 2f 1fc39500'), 800, 600],
  ['WebP VP8X', bytes('52494646 00000000 57454250 56503858 00000000 00000000 1f0300 570200'), 800, 600],
])('mede %s', (_type, file, width, height) => expect(imageSize(file)).toEqual({ width, height }))

it('não adivinha outro formato', () => expect(imageSize(bytes('3c737667'))).toBeNull())

let project: string
beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), 'imagens-'))
  mkdirSync(join(project, 'src'))
  writeFileSync(join(project, 'src', 'capa.png'), PNG)
  writeFileSync(join(project, 'src', 'main.ts'), `import capa from './capa.png?image'\nconsole.log(capa)\n`)
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(project, { recursive: true, force: true })
})

/** Faz as contas do sharp sem converter nada. */
function fakeSharp(width: number, height: number) {
  const made: number[] = []
  const sharp: Sharp = () => {
    let to = 0
    const picture: ReturnType<Sharp> = {
      metadata: async () => ({ width, height }),
      rotate: () => picture,
      resize: (value) => {
        to = value
        return picture
      },
      webp: () => picture,
      toBuffer: async () => {
        made.push(to)
        return Buffer.from(`webp de ${to}`)
      },
    }
    return picture
  }
  return { sharp, made }
}

async function bundle(sharp: Sharp | null) {
  await build({
    root: project,
    configFile: false,
    logLevel: 'silent',
    plugins: [imagePlugin(project, async () => sharp)],
    build: { rollupOptions: { input: join(project, 'src', 'main.ts') }, minify: false },
  })
  return readdirSync(join(project, 'dist', 'assets')).map((file) => file.replace(/-[\w-]{8}(\.\w+)$/, '$1'))
}

it('gera as larguras que cabem na original e, na segunda vez, usa as guardadas', async () => {
  const { sharp, made } = fakeSharp(1500, 750)
  expect(await bundle(sharp)).toEqual(expect.arrayContaining(['capa-640.webp', 'capa-1080.webp', 'capa-1500.webp']))
  expect(made).toEqual([640, 1080, 1500, 8]) // 8: a miniatura
  await bundle(sharp)
  expect(made).toHaveLength(4)
}, 30_000)

it('sem o sharp segue com a original e avisa', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const files = await bundle(null)
  expect(files).toContain('capa.png')
  expect(files.some((file) => file.endsWith('.webp'))).toBe(false)
  expect(log).toHaveBeenCalledWith(expect.stringMatching(/^\[fluxstack\] src.capa\.png .*bun add -d sharp$/))
}, 30_000)
