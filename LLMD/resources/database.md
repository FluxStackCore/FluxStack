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
| `index.ts`    | `db()` e as tabelas (`SCHEMA`); acrescente as suas ali                      |
| `accounts.ts` | `SqliteUserProvider`, `setRole(id, 'admin')` e `changePassword(id, senha)`   |
| `sessions.ts` | `SqliteSessionStore`: sessões; apaga as vencidas a cada minuto              |
| `jobs.ts`     | `SqliteJobStore`: a fila das [tarefas em segundo plano](./background-jobs.md) |

Num projeto que já existe, copie essa pasta do repositório do FluxStack, com `core/utils/process-singleton.ts` e a linha
`sqliteFile` de `config/system/database.config.ts`, troque o `initAuth()` e ponha `jobs.use(new SqliteJobStore())` depois dele.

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
- SQLite serve um servidor. Com vários, use um banco em rede e um `sessionStore` compartilhado.

## Outro banco

`provider` implementa `UserProvider` e `sessionStore` implementa `CacheDriver` (`app/server/auth/contracts.ts` e
`core/types/cache.ts`). Parta de `app/server/db/accounts.ts`; o que não pode faltar:

- `createUser` recusa e-mail repetido com `AuthValidationError`, conferido pelo banco (índice único), porque dois cadastros podem
  chegar juntos;
- `getRoles()` da conta alimenta `static auth = { roles: ['admin'] }` dos Live Components; depois de mudar papel, nome ou senha,
  chame `await accountChanged(userId)` (`@server/auth/live`);
- `toJSON()` vai para o navegador da própria pessoa: nunca inclua o hash da senha.

A conexão deve ser uma por processo. Páginas e Server Actions rodam numa cópia própria do código do servidor, então uma variável no
topo do módulo criaria duas:

```ts
import { processSingleton } from '@core/utils/process-singleton'

export const db = () => processSingleton('postgres', () => new SQL(databaseConfig.url))
```

Pelo mesmo motivo, `instanceof` com uma classe sua pode dar `false` entre uma rota e uma página: compare um campo.
