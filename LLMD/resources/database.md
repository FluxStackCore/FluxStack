# Banco de dados, contas e sessões

Por padrão, contas e sessões ficam na memória e somem ao reiniciar o servidor. O login usa o que você entregar ao
`initAuth()`, em `app/server/index.ts`:

```ts
initAuth({
  provider: new SqliteUserProvider(), // contas
  sessionStore: new SqliteSessionStore(), // sessões, tokens e contagem de tentativas
})
```

Os dois são independentes, e a ordem com outras linhas do arquivo não importa. Trocar só o `provider` guarda as contas, mas
todo mundo sai a cada deploy.

## SQLite pronto

```bash
bunx create-fluxstack my-app --db sqlite
```

O projeto já vem ligado a `app/server/db/`, sem dependência nova (é o `bun:sqlite`):

| Arquivo       | O que tem                                                                   |
| ------------- | --------------------------------------------------------------------------- |
| `index.ts`    | `db()`: abre o banco e aplica as migrações                                  |
| `migrations/` | as tabelas, em arquivos `.sql` numerados; as suas entram em arquivos novos  |
| `accounts.ts` | `SqliteUserProvider`, `setRole(id, 'admin')` e `changePassword(id, senha)`, de administrador |
| `sessions.ts` | `SqliteSessionStore`: sessões; apaga as vencidas a cada minuto              |
| `jobs.ts`     | `SqliteJobStore`: a fila das [tarefas em segundo plano](./background-jobs.md) |

Num projeto que já existe, copie essa pasta do repositório do FluxStack, com `core/server/db/migrate.ts`,
`core/utils/process-singleton.ts` e a linha `sqliteFile` de `config/system/database.config.ts`, troque o `initAuth()` e ponha
`jobs.use(new SqliteJobStore())` depois dele.

```tsx
// Em rotas, Live Components, Server Actions e páginas:
import { db } from '@server/db'

const tasks = db().query<Task, [number]>('SELECT * FROM tasks WHERE project_id = ?').all(projectId)
```

- O arquivo é `data/app.sqlite` (`SQLITE_FILE`), relativo à pasta de onde o servidor é ligado, e fica fora do Git.
- Docker: o `docker-compose.yml` do build já guarda `/app/data` e `/app/uploads` em volumes. Com `docker run`, passe
  `-v dados:/app/data -v envios:/app/uploads`, senão o banco e os arquivos vão embora com o contêiner. Ver [Publicar](./deploy.md).
- Em `bun test` o banco é novo e na memória (`:memory:`).
- `bun run build` monta as páginas de endereço fixo lendo o banco da máquina do build. Se ele não existir ali, use
  `export const prerender = false` na página ou `RSC_PRERENDER=false`.
- SQLite serve um servidor, que é o único a gravar. Mais de um processo gravando o tempo todo (vários servidores, um
  script que roda sem parar) é caso de um banco em rede, como o Postgres, com um `sessionStore` compartilhado: veja
  [Outro banco](#outro-banco).

## Migrações

Toda mudança no banco é um arquivo `.sql` novo em `app/server/db/migrations/`:

```
app/server/db/migrations/0001_contas_sessoes_tarefas.sql   (vem pronto)
app/server/db/migrations/0002_email_confirmado.sql         (vem pronto)
app/server/db/migrations/0003_tarefas.sql                  (o seu)
```

```sql
-- 0003_tarefas.sql
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE
);
```

```sql
-- 0004_prazo.sql: coluna nova numa tabela que já tem dados
ALTER TABLE tasks ADD COLUMN due TEXT;
```

Ao ligar, o servidor abre o banco (o `db()` de `app/server/index.ts`), aplica em ordem de nome os arquivos que ainda não
rodaram e anota cada um na tabela `migrations`. Não há comando para rodar. Com o `bun run dev` já ligado, reinicie-o depois
de criar ou corrigir o arquivo: salvar um `.sql` não reinicia o servidor (salvar qualquer `.ts` dele, sim).

- **Um arquivo, uma transação.** Com erro, nada do arquivo fica no banco, o servidor não liga e a mensagem traz o nome do arquivo
  (no dev, ela aparece na tela de erro). Corrija e ligue de novo: segue de onde parou. Por isso o arquivo não pode ter `BEGIN`,
  `COMMIT` nem `ROLLBACK`.
- **Arquivo aplicado não se edita.** Ele não roda de novo, e o banco de produção ficaria diferente do seu. O conserto é
  outro arquivo. Não há "down". Em desenvolvimento, antes de mandar para o Git, pode: apague `data/app.sqlite` e ligue de novo.
- **Ordem é o nome.** Use o número com zeros à esquerda. Dois ramos que criam o mesmo número não quebram (o registro é pelo nome
  inteiro), mas renumere o seu antes do merge se um depender do outro.
- **Vários servidores ligando juntos** aplicam uma vez só: um reserva a escrita do banco, e os outros esperam por até 10 minutos.
- **Produção:** `bun run build` copia a pasta para `dist/app/server/db/migrations`. O servidor a procura a partir da pasta de onde
  é ligado, como faz com `data/app.sqlite`; se não achar, não liga e diz o caminho que procurou.

### Mudar ou tirar uma coluna

O SQLite aceita `ADD COLUMN`, `RENAME COLUMN`, `RENAME TO` e `DROP COLUMN` (este último só em coluna sem índice e sem chave). Para
o resto (mudar tipo, tirar `NOT NULL`, mexer em chave estrangeira) recrie a tabela no mesmo arquivo:

```sql
-- 0005_prazo_obrigatorio.sql
CREATE TABLE tasks_new (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  due TEXT NOT NULL DEFAULT '',
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE
);
INSERT INTO tasks_new (id, title, due, user_id) SELECT id, title, coalesce(due, ''), user_id FROM tasks;
DROP TABLE tasks;
ALTER TABLE tasks_new RENAME TO tasks;
-- índices e gatilhos da tabela antiga foram embora com ela: crie de novo aqui
```

Durante uma migração as chaves estrangeiras ficam **desligadas**, e é isso que torna a receita segura: com elas ligadas, o
`DROP TABLE` apagaria as linhas de toda tabela que aponta para a recriada com `ON DELETE CASCADE`. Em troca:

- nada é apagado em cascata dentro de uma migração: se você apaga linhas, apague as dependentes no mesmo arquivo;
- antes de gravar, o banco é conferido. Se a migração deixar alguma linha apontando para uma que não existe, ela é desfeita e
  o erro diz em qual tabela.

### Testar antes de mandar para produção

1. **Do zero:** `bun test` usa um banco novo na memória e aplica todos os arquivos. Um teste que usa a tabela já prova que o SQL roda.
2. **Com os dados de verdade:** tire uma cópia do banco de produção (veja [Cópia de segurança](#cópia-de-segurança)) e ligue o
   servidor nela: `SQLITE_FILE=copia.sqlite bun run dev`. O log mostra `Migração aplicada: app/0005_...`; confira as telas e as
   contagens. Deu errado? Apague a cópia, corrija o arquivo e repita.

### Migração demorada

Enquanto um arquivo roda, a escrita do banco é dele. Recriar uma tabela de milhões de linhas pode levar minutos, e nesse tempo:

- outra instância que esteja ligando espera (até 10 minutos; depois desiste e avisa que o banco está em uso);
- o servidor antigo que ainda atende, numa troca de versão sem parada, continua lendo, mas cada gravação dele espera até 5 s e
  falha com `database is locked`.

Para tabela grande, pare o servidor antigo antes, ou divida a mudança em passos pequenos (coluna nova primeiro, cópia dos dados
em lotes por uma [tarefa em segundo plano](./background-jobs.md), troca depois).

### Vindo da 1.25

Até a 1.25 as tabelas ficavam em `SCHEMA`, dentro de `app/server/db/index.ts`. O `bun run cli upgrade` traz o arquivo novo, a
linha `db()` em `app/server/index.ts` (o banco passa a abrir ao ligar, e não no primeiro pedido) e o `0001`, que usa
`IF NOT EXISTS`: num banco que já tem `users`, `sessions` e `jobs`, ele só fica registrado, e os dados não mudam.
Se você acrescentou tabelas ao `SCHEMA`, o upgrade aponta conflito nesse arquivo. Fique com a versão nova e leve as suas tabelas
para um `0003_...sql`, mantendo o `IF NOT EXISTS` delas (em produção elas já existem). O que vier depois dispensa o `IF NOT EXISTS`.

## Cópia de segurança

Nunca copie `data/app.sqlite` com o servidor ligado (`cp`, `rsync`, snapshot da pasta). As gravações recentes ficam em
`app.sqlite-wal`, e a cópia do arquivo sozinho sai sem elas, ou pela metade. Peça a cópia ao próprio SQLite:

```ts
// scripts/backup.ts — bun scripts/backup.ts, pelo cron da máquina ou por uma tarefa agendada
import { Database } from 'bun:sqlite'

const copy = `backups/app-${new Date().toISOString().slice(0, 10)}.sqlite`
const db = new Database('data/app.sqlite', { readonly: true })
db.exec('PRAGMA busy_timeout = 5000')
db.query('VACUUM INTO ?').run(copy) // a pasta precisa existir, e o arquivo não
db.close()
```

A cópia é um banco inteiro e consistente, do instante em que começou, e o servidor continua gravando enquanto ela é feita.
Com o `sqlite3` instalado, `sqlite3 data/app.sqlite ".backup backups/app.sqlite"` faz o mesmo.

Medido num banco de 60 MB, com o servidor gravando a cada 5 ms e a cópia feita por outro processo:

| Como a cópia foi feita                              | Gravação mais lenta do servidor | A cópia                              |
| --------------------------------------------------- | ------------------------------- | ------------------------------------ |
| `VACUUM INTO` (o script acima)                      | menos de 100 ms                 | completa                             |
| copiar o arquivo dentro de uma transação de escrita | 2 s (o tempo da cópia)          | sem o que ainda estava no `-wal`     |
| copiar só o arquivo                                 | não atrasa                      | sem o que ainda estava no `-wal`     |

Para restaurar: pare o servidor, ponha a cópia no lugar de `data/app.sqlite` e apague `app.sqlite-wal` e `app.sqlite-shm`.

### Outro processo no mesmo banco

O `bun:sqlite` é síncrono: se outro processo está com a escrita do banco, cada gravação do servidor espera por ele, por até
5 s, e nesse tempo nenhum outro pedido anda. Depois dos 5 s ela falha com `database is locked`. Leituras não esperam.
Um script de manutenção, uma importação ou um console aberto no banco de produção devem, por isso:

- gravar em transações curtas: mil linhas por vez, e não um `BEGIN` em volta de uma hora de trabalho;
- nunca deixar uma transação aberta enquanto esperam rede, disco lento ou alguém digitar;
- abrir o banco só para leitura (`{ readonly: true }`) quando só vão ler.

Mudança grande de estrutura é caso de [migração](#migração-demorada), que tem espera própria.

## Drizzle (opcional)

O framework não usa ORM: contas, sessões e tarefas são SQL direto. Para consultas tipadas nas **suas** tabelas, o Drizzle roda
sobre a conexão que o projeto já tem. As tabelas do framework (`users`, `sessions`, `jobs`, `migrations`) **não entram no schema
do Drizzle**: ele tentaria criá-las de novo.

```bash
bun add drizzle-orm && bun add -d drizzle-kit
```

```ts
// app/server/db/orm.ts
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { processSingleton } from '@core/utils/process-singleton'
import { db } from '@server/db'

/** O Drizzle sobre a conexão do app: não abre outra. */
export const orm = () => processSingleton('drizzle', () => drizzle({ client: db() }))
```

```ts
// app/server/db/schema.ts
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const tasks = sqliteTable('tasks', {
  id: integer().primaryKey(),
  title: text().notNull(),
  done: integer({ mode: 'boolean' }).notNull().default(false),
  userId: integer('user_id').notNull(),
})
```

```ts
// drizzle.config.ts, na raiz: a saída é a pasta de migrações do projeto
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'sqlite',
  schema: './app/server/db/schema.ts',
  out: './app/server/db/migrations',
})
```

```ts
import { eq } from 'drizzle-orm'
import { orm } from '@server/db/orm'
import { tasks } from '@server/db/schema'

const open = orm().select().from(tasks).where(eq(tasks.done, false)).all()
```

A cada mudança no schema, `bunx drizzle-kit generate` escreve um `.sql` novo na pasta, e ele é aplicado ao ligar o servidor,
como qualquer [migração](#migrações). O que um lado grava o outro lê: é a mesma conexão.

- **Não use `drizzle-kit migrate` nem `push`.** Eles têm um registro próprio do que já rodou, separado da tabela `migrations`.
- **Leia o `.sql` gerado antes de ligar o servidor:** é ele que roda em produção. Num teste com o drizzle-kit 0.31, uma coluna
  nova criada no mesmo passo em que a tabela foi recriada veio preenchida com o próprio nome (`'due'`) em todas as linhas.
- A pasta `migrations/meta/` é do drizzle-kit (ele compara o schema com ela) e vai para o Git. O servidor a ignora.
- A numeração dele começa em `0000`, então os arquivos dele podem rodar antes do `0001` do framework num banco novo. Não há
  conflito: o registro é pelo nome do arquivo, e as suas tabelas não dependem das do framework para serem criadas.
- Quando o Drizzle recria uma tabela, as linhas das que apontam para ela continuam lá: vale o que está em
  [Mudar ou tirar uma coluna](#mudar-ou-tirar-uma-coluna).
- Para ler `users` com tipos (um `join` com o dono da tarefa), declare a tabela num arquivo **fora** do `schema` do
  `drizzle.config.ts`, só com as colunas que você lê. O drizzle-kit não a vê, e nenhuma migração é gerada:

```ts
// app/server/db/framework-tables.ts
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const users = sqliteTable('users', {
  id: integer().primaryKey(),
  name: text().notNull(),
  email: text().notNull(),
})
```

Prisma tem gerador de código e motor próprios: siga a documentação dele, apontando para o mesmo arquivo. Nesse caso, deixe as
migrações das suas tabelas com ele e as do framework com a pasta `migrations/`.

## Outro banco

`provider` implementa `UserProvider` e `sessionStore` implementa `CacheDriver` (`app/server/auth/contracts.ts` e
`core/types/cache.ts`). Parta de `app/server/db/accounts.ts`; o que não pode faltar:

- `createUser` recusa e-mail repetido com `AuthValidationError`, conferido pelo banco (índice único), porque dois cadastros podem
  chegar juntos;
- `getRoles()` da conta alimenta `static auth = { roles: ['admin'] }` dos Live Components; depois de mudar papel, nome ou senha,
  chame `await accountChanged(userId)` (`@server/auth/live`);
- `updateAccount()` e `isEmailVerified()` são o que "esqueci a senha" e a confirmação de e-mail usam:
  [Contas com outro banco](./account-emails.md#com-outro-banco);
- `toJSON()` vai para o navegador da própria pessoa: nunca inclua o hash da senha.

A conexão deve ser uma por processo. Páginas e Server Actions rodam numa cópia própria do código do servidor, então uma variável no
topo do módulo criaria duas:

```ts
import { processSingleton } from '@core/utils/process-singleton'

export const db = () => processSingleton('postgres', () => new SQL(databaseConfig.url))
```

Pelo mesmo motivo, `instanceof` com uma classe sua pode dar `false` entre uma rota e uma página: compare um campo.
