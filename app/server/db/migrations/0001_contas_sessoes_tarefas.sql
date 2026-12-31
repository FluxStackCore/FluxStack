-- Tabelas do framework. Com IF NOT EXISTS: num banco criado antes das migrações (até a 1.25) elas já existem, e este
-- arquivo só fica registrado. Não edite um arquivo já aplicado: mudanças vão num arquivo novo (0002_...).
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  remember_token TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER);
CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions (expires_at);
-- run_at: hora de rodar, ou até quando é de quem pegou (running = 1), ou NULL nas que falharam
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  payload TEXT NOT NULL,
  run_at INTEGER,
  running INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  cron TEXT,
  error TEXT,
  failed_at INTEGER
);
CREATE INDEX IF NOT EXISTS jobs_run_at ON jobs (run_at);
