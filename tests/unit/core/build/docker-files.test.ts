import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const project = mkdtempSync(join(tmpdir(), 'fluxstack-docker-'))
afterAll(() => rmSync(project, { recursive: true, force: true }))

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
