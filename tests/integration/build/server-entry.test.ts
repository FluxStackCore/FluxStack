// O pacote do servidor leva os Live Components e as salas. Em produção ninguém gera as listas nem as lê do disco:
// elas entram pela entrada que o build escreve em `.fluxstack/` (FluxStackCore/FluxStack#116).
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, expect, it } from 'vitest'

const work = mkdtempSync(join(tmpdir(), 'fluxstack-entrada-'))
afterAll(() => rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }))

const bun = (cwd: string, ...args: string[]) =>
  execFileSync('bun', args, {
    cwd,
    encoding: 'utf-8',
    timeout: 100_000,
    env: { ...process.env, NODE_ENV: 'production' },
  })

const core = (file: string) => JSON.stringify(resolve('core', file))

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(work, 'projeto-'))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, file, '..'), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  return dir
}

// O que o plugin de Live faz ao ligar, sem o resto do servidor.
const SERVER = `import { loadLiveLists } from ${core('server/live/registry.ts')}
const { components, rooms } = await loadLiveLists()
console.log(JSON.stringify({ components: components.map((c) => c.name), rooms: rooms.flatMap((room) => Object.keys(room)) }))
`

/** Monta com o empacotador de verdade e roda o resultado numa pasta que só tem ele. */
function buildAndRun(dir: string): { components: string[]; rooms: string[] } {
  const script = `
    const { Bundler } = await import(${core('build/bundler.ts')})
    const bundler = new Bundler({ target: 'bun', outDir: 'dist', sourceMaps: false })
    const { success, error } = await bundler.bundleServer('app/server/index.ts')
    if (!success) throw new Error(error)`
  bun(dir, '-e', script)
  const alone = mkdtempSync(join(work, 'producao-'))
  cpSync(join(dir, 'dist'), alone, { recursive: true })
  return JSON.parse(bun(alone, 'index.js'))
}

it('o servidor montado tem os componentes e as salas, numa pasta sem app/ nem .fluxstack/', () => {
  const dir = project({
    'app/server/index.ts': SERVER,
    // Sem importar pacote nenhum: o projeto de teste fica fora do repositório.
    'app/server/live/Contador.ts': 'class LiveComponent {}\nexport class Contador extends LiveComponent {}\n',
    'app/server/live/Placar.ts': 'class LiveComponent {}\nexport class Placar extends LiveComponent {}\n',
    'app/server/live/rooms/Sala.ts': 'export class Sala {}\n',
  })
  expect(buildAndRun(dir)).toEqual({ components: ['Contador', 'Placar'], rooms: ['Sala'] })
  expect(readdirSync(join(dir, '.fluxstack')).sort()).toEqual([
    '.gitignore',
    'index.ts',
    'live-components.ts',
    'live-rooms.ts',
    'live.ts',
  ])
  expect(existsSync(join(dir, 'core'))).toBe(false)
}, 120_000)

it('projeto sem app/server/live também monta e liga, sem nenhum', () => {
  expect(buildAndRun(project({ 'app/server/index.ts': SERVER }))).toEqual({ components: [], rooms: [] })
}, 120_000)

// As listas do disco importam outra cópia do @fluxstack/live, a de node_modules: o servidor ligava, dizia que tinha os
// componentes, e nenhum montava.
it('montado sem a entrada gerada, o servidor para ao ligar e diz o que fazer, mesmo com as listas no disco', () => {
  const dir = project({
    'app/server/index.ts': SERVER,
    'app/server/live/Contador.ts': 'class LiveComponent {}\nexport class Contador extends LiveComponent {}\n',
  })
  bun(dir, '-e', `(await import(${core('build/live-files.ts')})).writeLiveFiles()`)
  // Sem empacotar, as listas do disco valem.
  expect(JSON.parse(bun(dir, 'app/server/index.ts'))).toEqual({ components: ['Contador'], rooms: [] })

  bun(dir, 'build', 'app/server/index.ts', '--target', 'bun', '--outdir', 'meu')
  const { status, stdout, stderr } = spawnSync('bun', ['meu/index.js'], {
    cwd: dir,
    encoding: 'utf-8',
    timeout: 60_000,
  })
  expect({ status, stdout }).toEqual({ status: 1, stdout: '' })
  expect(stderr).toContain('montado sem os Live Components')
  expect(stderr).toContain('bun run build')
}, 120_000)
