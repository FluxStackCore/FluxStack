// Criar, editar e apagar um Live Component ou uma sala com o `bun run dev` ligado. Um `bun --watch` de verdade: as
// listas ficam em `.fluxstack/`, e é dele que depende vê-las mudar sem entrar num laço de reinícios.
import { spawn } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'

const root = mkdtempSync(join(tmpdir(), 'fluxstack-dev-listas-'))
const live = join(root, 'app/server/live')
// Sem importar pacote nenhum: o projeto de teste fica fora do repositório.
const component = (name: string, body = '') =>
  `class LiveComponent {}\nexport class ${name} extends LiveComponent {${body}}\n`
const save = (file: string, text: string) => writeFileSync(join(live, file), text)

mkdirSync(join(live, 'rooms'), { recursive: true })
save('Contador.ts', component('Contador'))
// A pasta do processo é a do projeto: o `bun --watch` só vigia o que está dentro dela.
const dev = spawn('bun', ['--watch', resolve('tests/fixtures/dev-live-lists.ts')], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'ignore'],
})
let output = ''
dev.stdout.on('data', (text: Buffer) => (output += text))

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/**
 * Espera o servidor religar com estes nomes e parar por aí. O arquivo e a lista mudam quase juntos, e isso pode
 * religá-lo duas vezes; um laço não para nunca.
 */
async function restarted(...names: string[]) {
  const text = `LIGOU [${names.join(',')}]`
  await vi.waitFor(() => expect(output).toContain(text), { timeout: 15_000, interval: 50 })
  for (let rounds = 0; output !== ''; rounds++) {
    if (rounds === 6) throw new Error(`o servidor não para de religar:\n${output}`)
    expect(output.trim().split('\n').at(-1)).toBe(text)
    output = ''
    await wait(1500)
  }
}

beforeAll(async () => {
  await vi.waitFor(() => expect(output).toContain('LIGOU [Contador]'), { timeout: 30_000, interval: 50 })
}, 40_000)
afterAll(async () => {
  const closed = new Promise((done) => dev.once('close', done))
  dev.kill('SIGKILL')
  await closed
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

it('ligar não religa, e gravar outra coisa na pasta gerada também não', async () => {
  await wait(1500)
  expect(output.trim()).toBe('LIGOU [Contador]')
  writeFileSync(join(root, '.fluxstack/routes.d.ts'), 'interface FluxStackPages {}\n')
  await wait(1500)
  expect(output.trim()).toBe('LIGOU [Contador]')
  output = ''
})

it('componente e sala em arquivo novo entram na lista sem religar à mão', async () => {
  save('Placar.ts', component('Placar'))
  await restarted('Contador', 'Placar')
  save('rooms/Sala.ts', 'export class Sala {}\n')
  await restarted('Contador', 'Placar', 'Sala')
}, 60_000)

it('editar: o que muda no arquivo vale, e a classe que troca de nome troca na lista', async () => {
  save('Placar.ts', component('Placar', ' static versao = 2 '))
  await restarted('Contador', 'Placar@2', 'Sala')
  save('Placar.ts', component('Ranking'))
  await restarted('Contador', 'Ranking', 'Sala')
}, 60_000)

it('apagar tira da lista, e o servidor liga sem o arquivo', async () => {
  rmSync(join(live, 'Placar.ts'))
  await restarted('Contador', 'Sala')
  rmSync(join(live, 'rooms/Sala.ts'))
  await restarted('Contador')
}, 60_000)

it('nada disso escreve em core/', () => {
  expect(existsSync(join(root, 'core'))).toBe(false)
  expect(existsSync(join(root, '.fluxstack/live-components.ts'))).toBe(true)
})
