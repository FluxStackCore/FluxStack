import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const project = mkdtempSync(join(tmpdir(), 'fluxstack-docker-'))
afterAll(() => rmSync(project, { recursive: true, force: true }))

describe('Dockerfile da raiz, para montar a partir do Git', () => {
  const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf-8').replaceAll('\r\n', '\n')

  it('segredos e dados desta máquina ficam fora da imagem', () => {
    const ignored = read('.dockerignore').split('\n')
    for (const line of ['.env', '.env.*', 'data/', 'uploads/', '.git/']) expect(ignored).toContain(line)
    expect(read('Dockerfile')).not.toMatch(/^(ARG|ENV) .*(SECRET|KEY|TOKEN|PASSWORD)/m)
  })

  it('banco e envios têm pastas que o usuário do contêiner pode gravar', () => {
    expect(read('Dockerfile')).toMatch(/mkdir data uploads logs && chown fluxstack:fluxstack \/app data uploads logs/)
  })

  it('monta também a SPA, que não tem app/client/dist', () => {
    expect(read('Dockerfile')).toMatch(/^RUN bun run build && mkdir -p public app\/client\/dist /m)
  })

  // O servidor roda em /app e as lê de app/server/db/migrations, não de dist/. Sem elas, com `--db sqlite`, ele não liga.
  it('leva as migrações para onde o servidor as procura', () => {
    const image = read('Dockerfile')
    expect(image).toMatch(/^COPY --from=builder .*\/app\/dist\/app\/server\/db \.\/app\/server\/db$/m)
    expect(image).toMatch(/^RUN bun run build && mkdir -p .*dist\/app\/server\/db$/m) // projeto sem banco não a tem
  })
})

describe('arquivos Docker do build', () => {
  it('os segredos do .env ficam fora da imagem e entram ao rodar', () => {
    writeFileSync(join(project, '.env'), 'NODE_ENV=development\nJWT_SECRET=segredo\n')
    writeFileSync(join(project, 'package.json'), '{"name":"x"}')
    mkdirSync(join(project, 'app/server/db/migrations'), { recursive: true })
    writeFileSync(join(project, 'app/server/db/migrations/0002_tarefas.sql'), 'CREATE TABLE tasks (id INTEGER);')
    const builder = JSON.stringify(join(process.cwd(), 'core/build/index.ts'))
    const script = `const { FluxStackBuilder } = await import(${builder})
      await new FluxStackBuilder({ app: { name: 'x' }, build: { outDir: 'dist' } }).createDockerFiles()`
    const run = spawnSync('bun', ['-e', script], { cwd: project, encoding: 'utf-8', timeout: 60_000 })
    expect(run.status, run.stderr).toBe(0)

    const ignored = readFileSync(join(project, 'dist/.dockerignore'), 'utf-8').split('\n')
    expect(ignored).toContain('.env')
    expect(readFileSync(join(project, 'dist/docker-compose.yml'), 'utf-8')).toContain('env_file: .env')

    // Pergunta se o servidor pode atender, na porta em que ele escuta. O compose usa a da imagem.
    for (const file of ['Dockerfile', 'dist/Dockerfile']) {
      const image = readFileSync(join(file === 'Dockerfile' ? process.cwd() : project, file), 'utf-8')
      const command = /^HEALTHCHECK [^\n]*\\\r?\n {2}CMD bun -e '([^'\n]+)'\r?$/m.exec(image)?.[1]
      expect(command, file).toContain('/api/ready')
      expect(command, file).toContain('process.env.PORT || 3000')
    }
    expect(readFileSync(join(project, 'dist/docker-compose.yml'), 'utf-8')).not.toContain('healthcheck')

    // Banco e arquivos recebidos sobrevivem à troca do contêiner, em pastas que o usuário dele pode gravar.
    const compose = readFileSync(join(project, 'dist/docker-compose.yml'), 'utf-8')
    const dockerfile = readFileSync(join(project, 'dist/Dockerfile'), 'utf-8')
    for (const [volume, folder] of [
      ['data', '/app/data'],
      ['uploads', '/app/uploads'],
    ]) {
      expect(compose).toContain(`      - ${volume}:${folder}\n`)
      expect(compose).toMatch(new RegExp(`^volumes:\\n(  \\w+:\\n)*  ${volume}:$`, 'm'))
      expect(dockerfile).toMatch(new RegExp(`mkdir -p .*${folder}.*&& chown -R fluxstack:fluxstack /app`))
    }

    // O servidor pronto lê as migrações do disco, no mesmo caminho do projeto.
    expect(readFileSync(join(project, 'dist/app/server/db/migrations/0002_tarefas.sql'), 'utf-8')).toContain('tasks')
  }, 60_000)
})
