/** O `docker-compose.yml` que o build põe em `dist/`. */
import { existsSync, readFileSync } from 'fs'

const DATABASE = 'app/server/db/index.ts'

/** O projeto guarda os dados no Postgres (criado com `--db postgres`)? Mesmo que as contas sejam de um provider próprio. */
export const usesPostgres = (): boolean =>
  existsSync(DATABASE) && readFileSync(DATABASE, 'utf-8').includes('migratePostgres(')

const MISSING_PASSWORD =
  'defina POSTGRES_PASSWORD no .env ao lado deste arquivo (openssl rand -hex 24). Banco gerenciado? Defina MANAGED_DATABASE_URL e POSTGRES_REPLICAS=0'

const POSTGRES_NOTES = `# O Postgres sobe junto. No .env ao lado, POSTGRES_PASSWORD com letras e números (openssl rand -hex 24): a senha vale
# a partir da primeira subida, quando o banco é criado. O DATABASE_URL do .env é o do desenvolvimento, e aqui não vale.
#
# Já tem um banco gerenciado (Neon, Supabase, RDS...)? No .env, no lugar da senha, para o daqui não subir:
#   MANAGED_DATABASE_URL=postgres://usuario:senha@host:5432/banco
#   POSTGRES_REPLICAS=0
`

const POSTGRES_SITE = `      - DATABASE_URL=\${MANAGED_DATABASE_URL:-postgres://app:\${POSTGRES_PASSWORD:?${MISSING_PASSWORD}}@postgres:5432/app}
    depends_on:
      postgres:
        condition: service_healthy
`

const POSTGRES_SERVICE = `
  # Sem porta publicada: só o site o alcança, pela rede do compose
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:-}
      POSTGRES_DB: app
    volumes:
      - postgres:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d app"]
      interval: 5s
      timeout: 5s
      retries: 30
    restart: unless-stopped
    deploy:
      replicas: \${POSTGRES_REPLICAS:-1}
`

export const productionCompose = (postgres: boolean): string => `${postgres ? POSTGRES_NOTES : ''}services:
  fluxstack:
    build: .
    ports:
      - "3000:3000"
    env_file: .env
    environment:
      - NODE_ENV=production
      - PORT=3000
${postgres ? POSTGRES_SITE : ''}    # O que não pode sumir na troca do contêiner: o banco SQLite e os arquivos recebidos
    volumes:
      - data:/app/data
      - uploads:/app/uploads
    restart: unless-stopped
    # Mais que SHUTDOWN_TIMEOUT_MS: tempo de terminar os pedidos em andamento
    stop_grace_period: 15s
    deploy:
      resources:
        limits:
          memory: 512M
        reservations:
          memory: 256M
${postgres ? POSTGRES_SERVICE : ''}
  # Opcional: adicionar nginx reverse proxy
  # nginx:
  #   image: nginx:alpine
  #   ports:
  #     - "80:80"
  #   volumes:
  #     - ./nginx.conf:/etc/nginx/nginx.conf
  #   depends_on:
  #     - fluxstack
  #   restart: unless-stopped

volumes:
  data:
  uploads:
${postgres ? '  postgres:\n' : ''}`
