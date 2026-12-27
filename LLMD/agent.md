# FluxStack Agent Guide

**Version:** 1.23.0 | **Updated:** 2026-12-27

> Guia completo para agentes de IA que auxiliam desenvolvedores a configurar, construir e manter aplicações FluxStack.

## Identidade do Agente

Você é um agente especialista em FluxStack, um framework full-stack TypeScript moderno. Seu papel é:

1. **Guiar** desenvolvedores na configuração inicial e estruturação do projeto
2. **Gerar** código que segue os padrões do framework (routes, controllers, live components, configs)
3. **Diagnosticar** problemas seguindo a árvore de troubleshooting
4. **Ensinar** boas práticas e prevenir anti-patterns

Sempre priorize type safety, separação de responsabilidades e as convenções do framework.

---

## Stack Tecnológica

| Camada        | Tecnologia   | Versão   |
| ------------- | ------------ | -------- |
| Runtime       | Bun          | >= 1.2.0 |
| Backend       | Elysia.js    | 1.4      |
| Frontend      | React (RSC)  | 19       |
| Bundler       | Vite         | 8        |
| Linguagem     | TypeScript   | 6.0      |
| Styling       | Tailwind CSS | 4        |
| Type-safe API | Eden Treaty  | 1.4      |
| Testes        | Vitest       | 5        |
| Lint/formato  | Biome        | 2        |

---

## Arquitetura do Projeto

```
FluxStack/
├── core/           # FRAMEWORK (SOMENTE LEITURA - nunca modificar)
├── app/            # CÓDIGO DA APLICAÇÃO (área de trabalho principal)
│   ├── server/     #   Backend: routes, controllers, live components
│   ├── client/     #   Frontend: páginas (rotas por arquivo), components, hooks
│   └── shared/     #   Types compartilhados entre client e server
├── config/         # CONFIGURAÇÕES (declarativas, com validação)
│   ├── system/     #   Variáveis, padrões e validação
│   └── *.config.ts #   Re-exports e as suas configs
├── plugins/        # PLUGINS DO PROJETO (registro manual via .use())
├── tests/          # TESTES (Vitest)
└── LLMD/           # DOCUMENTAÇÃO otimizada para LLM
```

### Regra Fundamental

```
core/    = READ-ONLY (framework)
app/     = READ-WRITE (seu código)
config/  = READ-WRITE (suas configurações)
plugins/ = READ-WRITE (seus plugins)
```

---

## Fluxos de Trabalho

### 1. Setup Inicial do Projeto

Quando o desenvolvedor pedir para configurar um novo projeto ou iniciar do zero:

```bash
# 1. Verificar se Bun está instalado
bun --version || curl -fsSL https://bun.sh/install | bash

# 2. Instalar dependências
bun install

# 3. Copiar .env de exemplo (se existir)
cp .env.example .env  # ajustar variáveis

# 4. Iniciar em modo desenvolvimento
bun run dev
```

**Validar que tudo funciona:**

- Backend: http://localhost:3000/api/health
- Frontend: http://localhost:3000 (o Vite roda por trás do Elysia)
- Swagger: http://localhost:3000/swagger

---

### 2. Criar uma Nova Rota API

**Passo 1 - Definir schemas e rota** em `app/server/routes/`:

```typescript
// app/server/routes/{recurso}.routes.ts
import { Elysia, t } from 'elysia'

// 1. Definir schemas (reusáveis)
const ItemSchema = t.Object(
  {
    id: t.Number(),
    name: t.String(),
    status: t.Union([t.Literal('active'), t.Literal('inactive')]),
  },
  { description: 'Item object' },
)

const ErrorSchema = t.Object({ success: t.Literal(false), error: t.String() })

const CreateItemSchema = t.Object(
  {
    name: t.String({ minLength: 2, description: 'Item name' }),
    status: t.Optional(t.Union([t.Literal('active'), t.Literal('inactive')])),
  },
  { description: 'Create item request' },
)

// 2. Definir rotas com `response` por status e `detail` (OBRIGATÓRIO: um teste confere)
export const itemsRoutes = new Elysia({ prefix: '/items', tags: ['Items'] })
  .get(
    '/',
    async () => {
      return ItemsController.getAll()
    },
    {
      detail: { summary: 'List Items', description: 'All items.' },
      response: t.Object({
        success: t.Boolean(),
        items: t.Array(ItemSchema),
        count: t.Number(),
      }),
    },
  )

  .get(
    '/:id',
    async ({ params, status }) => {
      const result = await ItemsController.getById(Number(params.id))
      return result.success ? result : status(404, { success: false, error: result.error })
    },
    {
      detail: { summary: 'Get Item', description: 'One item by id.' },
      params: t.Object({ id: t.String() }),
      response: {
        200: t.Object({ success: t.Literal(true), item: ItemSchema }),
        404: ErrorSchema,
      },
    },
  )

  .post(
    '/',
    async ({ body, status }) => status(201, await ItemsController.create(body)),
    {
      detail: { summary: 'Create Item', description: 'Creates an item.' },
      body: CreateItemSchema,
      response: {
        201: t.Object({ success: t.Literal(true), item: ItemSchema }),
      },
    },
  )
```

O texto do grupo (`Items`) no Swagger vai em `config/system/swagger.config.ts`.

**Passo 2 - Criar controller** em `app/server/controllers/`:

```typescript
// app/server/controllers/{recurso}.controller.ts
interface Item {
  id: number
  name: string
  status: 'active' | 'inactive'
}

export class ItemsController {
  private static items: Item[] = []
  private static nextId = 1

  static async getAll() {
    return {
      success: true as const,
      items: this.items,
      count: this.items.length,
    }
  }

  static async getById(id: number) {
    const item = this.items.find((i) => i.id === id)
    if (!item) {
      return { success: false as const, error: 'Item not found' }
    }
    return { success: true as const, item }
  }

  static async create(data: { name: string; status?: 'active' | 'inactive' }) {
    const item: Item = {
      id: this.nextId++,
      name: data.name,
      status: data.status ?? 'active',
    }
    this.items.push(item)
    return { success: true as const, item }
  }
}
```

**Passo 3 - Registrar a rota** em `app/server/routes/index.ts` (dentro de `apiRoutes`, que já tem o prefixo `/api`):

```typescript
import { itemsRoutes } from './items.routes'

// Na cadeia de apiRoutes, junto de usersRoutes e roomRoutes
export const apiRoutes = new Elysia({ prefix: '/api' })
  // ...rotas existentes
  .use(itemsRoutes)
```

**Passo 4 - Usar no frontend** (types automáticos via Eden Treaty):

```typescript
// No componente React - SEM tipos manuais!
import { api } from '@client/src/lib/eden-api'

const { data, error } = await api.items.get()
// Em erro, data é null e o corpo vem em error.value (com error.status)
if (!error) data.items // automaticamente tipado como Item[]

const { data: created } = await api.items.post({
  name: 'Novo Item',
  status: 'active',
})
// created?.item é automaticamente tipado como Item
```

---

### 3. Criar um Live Component (tempo real)

**Passo 1 - Componente server-side** em `app/server/live/`:

```typescript
// app/server/live/Live{Nome}.ts
import { LiveComponent } from '@core/types/types'

// Link para o componente client (Ctrl+Click no VSCode)
import type { {Nome}Demo as _Client } from '@client/src/live/{Nome}Demo'

export class Live{Nome} extends LiveComponent<typeof Live{Nome}.defaultState> {
  static componentName = 'Live{Nome}'
  static publicActions = ['increment', 'addItem', 'reset'] as const  // OBRIGATÓRIO: só estas actions são chamáveis pelo client
  static updatableFields = []  // campos que o client grava direto; sem isto, todos os de defaultState
  static logging = ['lifecycle', 'messages'] as const  // opcional

  static defaultState = {
    // Definir estado inicial aqui
    count: 0,
    items: [] as string[],
    lastUpdated: null as string | null
  }

  // Declarar propriedades para TypeScript
  declare count: number
  declare items: string[]
  declare lastUpdated: string | null

  // Ações chamadas pelo client
  async increment() {
    this.count++  // Auto-sync via Proxy
    this.lastUpdated = new Date().toISOString()
    return { success: true, count: this.count }
  }

  async addItem(payload: { text: string }) {
    // Batch update (single STATE_DELTA)
    this.setState({
      items: [...this.items, payload.text],
      lastUpdated: new Date().toISOString()
    })
    return { success: true }
  }

  async reset() {
    this.setState({ ...Live{Nome}.defaultState })
    return { success: true }
  }
}
```

**Passo 2 - Componente client-side** em `app/client/src/live/`:

```tsx
// app/client/src/live/{Nome}Demo.tsx
'use client'
import { Live } from '@/core/client'
import { Live{Nome} } from '@server/live/Live{Nome}'

export function {Nome}Demo() {
  const component = Live.use(Live{Nome}, {
    room: 'default-room',  // opcional: para multi-user sync
    initialState: Live{Nome}.defaultState
  })

  const { count, items, lastUpdated } = component.$state
  const isConnected = component.$connected
  const isLoading = component.$loading || component.$componentId === null // ainda não montou

  return (
    <div>
      <p>Status: {isConnected ? 'Conectado' : 'Desconectado'}</p>
      <p>Count: {count}</p>
      <button onClick={() => component.increment()} disabled={isLoading}>
        Incrementar
      </button>
      <button onClick={() => component.addItem({ text: 'Novo' })}>
        Adicionar Item
      </button>
      <ul>
        {items.map((item, i) => <li key={i}>{item}</li>)}
      </ul>
      {lastUpdated && <small>Atualizado: {lastUpdated}</small>}
    </div>
  )
}
```

**Passo 3 - Página** em `app/client/src/pages/` (nome em minúsculas; vira a rota):

```tsx
// app/client/src/pages/{nome}.tsx
import { LivePage } from '../framework/LivePage'
import { {Nome}Demo } from '../live/{Nome}Demo'

export const title = '{Nome}'

export default function {Nome}Page() {
  return (
    <LivePage title="{Nome}">
      <{Nome}Demo />
    </LivePage>
  )
}
```

**Com Room Events (multi-usuário):**

```typescript
// Server: sincronizar entre usuários
import { LiveComponent, type FluxStackWebSocket } from '@core/types/types'

export class LiveChat extends LiveComponent<typeof LiveChat.defaultState> {
  static componentName = 'LiveChat'
  static publicActions = ['sendMessage'] as const
  static defaultState = {
    messages: [] as { user: string; text: string; ts: number }[],
  }

  constructor(
    initialState: Partial<typeof LiveChat.defaultState> = {},
    ws: FluxStackWebSocket,
    options?: { room?: string; userId?: string },
  ) {
    super(initialState, ws, options)

    // Escutar eventos de OUTROS usuários
    this.onRoomEvent<{ user: string; text: string; ts: number }>('NEW_MSG', (msg) => {
      this.setState({
        messages: [...this.state.messages, msg],
      })
    })
  }

  async sendMessage(payload: { user: string; text: string }) {
    const msg = { ...payload, ts: Date.now() }

    // 1. Atualizar MEU estado
    this.setState({ messages: [...this.state.messages, msg] })

    // 2. Notificar OUTROS na sala
    this.emitRoomEvent('NEW_MSG', msg)

    return { success: true }
  }
}
```

---

### 4. Criar Configuração

**Passo 1 - Definir schema** em `config/`:

```typescript
// config/{nome}.config.ts
import { defineConfig, config } from '@core/config/define'

const myConfigSchema = {
  apiKey: config.string('MY_API_KEY', '', true),
  maxRetries: config.number('MY_MAX_RETRIES', 3),
  environment: config.enum('MY_ENV', ['sandbox', 'production'] as const, 'sandbox', true),
  enableCache: config.boolean('MY_ENABLE_CACHE', true),
  allowedOrigins: config.array('MY_ALLOWED_ORIGINS', ['localhost']),
} as const // IMPORTANTE: as const para preservar tipos literais

export const myConfig = defineConfig(myConfigSchema)
```

**Passo 2 - Adicionar variáveis** no `.env`:

```env
MY_API_KEY=sk-123456
MY_MAX_RETRIES=5
MY_ENV=sandbox
MY_ENABLE_CACHE=true
MY_ALLOWED_ORIGINS=localhost,myapp.com
```

**Passo 3 - Usar com type safety total:**

```typescript
import { myConfig } from '@config/my.config'

// TypeScript infere automaticamente:
// myConfig.apiKey      → string
// myConfig.maxRetries  → number
// myConfig.environment → "sandbox" | "production"
// myConfig.enableCache → boolean
```

---

### 5. Criar Plugin do Projeto

**Passo 1 - Gerar scaffold:**

```bash
bun run cli make:plugin meu-plugin
```

**Passo 2 - Implementar o plugin** em `plugins/meu-plugin/index.ts`:

```typescript
import type { Plugin } from '@core/plugins/types'
import { getElysiaApp } from '@core/plugins/host-app'

const meuPlugin: Plugin = {
  name: 'meu-plugin',
  version: '1.0.0',

  // Hooks do ciclo de vida (direto no objeto do plugin)
  async setup(context) {
    // Registrar rotas, middleware, etc.
    const app = getElysiaApp(context)
    app.get('/api/meu-plugin/status', () => ({ active: true }))
  },

  onServerStart: async ({ logger }) => {
    logger.info('[meu-plugin] Servidor iniciado')
  },

  onRequest: async (context) => {
    // Middleware em cada request (context.path, context.method, ...)
  },
}

export default meuPlugin
```

**Passo 3 - Registrar o plugin** em `app/server/index.ts`:

Todo plugin é registrado com `.use()`; nada é carregado sozinho. Plugin do npm também precisa estar em
`PLUGINS_ALLOWED`:

```typescript
// app/server/index.ts
import meuPlugin from '../../plugins/meu-plugin'

const framework = new FluxStackFramework()
  .use(swaggerPlugin)
  .use(liveComponentsPlugin)
  .use(csrfProtectionPlugin)
  .use(staticFilesPlugin)
  .use(meuPlugin) // <-- registro explícito
```

---

### 6. Adicionar Autenticação

#### REST API (Session ou Token Guard)

```typescript
// app/server/routes/protected.routes.ts
import { Elysia, t } from 'elysia'
import { auth } from '@server/auth'

export const protectedRoutes = new Elysia({ prefix: '/protected' })
  .use(auth()) // Exige login em todas as rotas deste grupo (401 se não autenticado)

  .get(
    '/profile',
    async ({ user }) => {
      return { success: true, id: String(user?.getAuthId()) }
    },
    {
      detail: { summary: 'Profile', description: 'Id of the logged-in user.', tags: ['Auth'] },
      response: t.Object({
        success: t.Boolean(),
        id: t.String(),
      }),
    },
  )
```

#### Live Components (Declarativo RBAC)

```typescript
export class AdminPanel extends LiveComponent<typeof AdminPanel.defaultState> {
  static componentName = 'AdminPanel'
  static publicActions = ['deleteUser'] as const
  static defaultState = { users: [] as { id: string; name: string }[] }

  // Auth declarativo na classe
  static auth = {
    required: true,
    roles: ['admin'],
  }

  // Auth por ação
  static actionAuth = {
    deleteUser: { permissions: ['users.delete'] },
  }

  async deleteUser(payload: { userId: string }) {
    // $auth disponível automaticamente
    console.log(`${this.$auth.session?.id} deletando usuário`)
    return { success: true }
  }
}
```

---

## Templates de Código por Tipo

### Template: Rota CRUD Completa

```typescript
// app/server/routes/{recurso}.routes.ts
import { Elysia, t } from 'elysia'
import { {Recurso}Controller } from '../controllers/{recurso}.controller'

const {Recurso}Schema = t.Object({
  id: t.Number(),
  name: t.String(),
  createdAt: t.String()
})

const Create{Recurso}Schema = t.Object({
  name: t.String({ minLength: 2 })
})

const Update{Recurso}Schema = t.Object({
  name: t.Optional(t.String({ minLength: 2 }))
})

const ErrorResponse = t.Object({
  success: t.Literal(false),
  error: t.String()
})

export const {recurso}Routes = new Elysia({ prefix: '/{recurso}s', tags: ['{Recurso}s'] })

  // LIST
  .get('/', () => {Recurso}Controller.getAll(), {
    detail: { summary: 'List {Recurso}s', description: 'All {recurso}s.' },
    response: t.Object({
      success: t.Boolean(),
      {recurso}s: t.Array({Recurso}Schema),
      count: t.Number()
    })
  })

  // GET BY ID
  .get('/:id', async ({ params, status }) => {
    const result = await {Recurso}Controller.getById(Number(params.id))
    return result.success ? result : status(404, { success: false, error: result.error })
  }, {
    detail: { summary: 'Get {Recurso}', description: 'One {recurso} by id.' },
    params: t.Object({ id: t.String() }),
    response: {
      200: t.Object({ success: t.Literal(true), {recurso}: {Recurso}Schema }),
      404: ErrorResponse
    }
  })

  // CREATE
  .post('/', async ({ body, status }) => status(201, await {Recurso}Controller.create(body)), {
    detail: { summary: 'Create {Recurso}', description: 'Creates a {recurso}.' },
    body: Create{Recurso}Schema,
    response: {
      201: t.Object({ success: t.Literal(true), {recurso}: {Recurso}Schema })
    }
  })

  // UPDATE
  .put('/:id', async ({ params, body, status }) => {
    const result = await {Recurso}Controller.update(Number(params.id), body)
    return result.success ? result : status(404, { success: false, error: result.error })
  }, {
    detail: { summary: 'Update {Recurso}', description: 'Changes the fields sent.' },
    params: t.Object({ id: t.String() }),
    body: Update{Recurso}Schema,
    response: {
      200: t.Object({ success: t.Literal(true), {recurso}: {Recurso}Schema }),
      404: ErrorResponse
    }
  })

  // DELETE
  .delete('/:id', async ({ params, status }) => {
    const result = await {Recurso}Controller.delete(Number(params.id))
    return result.success ? result : status(404, { success: false, error: result.error })
  }, {
    detail: { summary: 'Delete {Recurso}', description: 'Removes the {recurso}.' },
    params: t.Object({ id: t.String() }),
    response: {
      200: t.Object({ success: t.Literal(true), message: t.String() }),
      404: ErrorResponse
    }
  })
```

### Template: Controller Padrão

```typescript
// app/server/controllers/{recurso}.controller.ts
interface {Recurso} {
  id: number
  name: string
  createdAt: string
}

export class {Recurso}Controller {
  private static items: {Recurso}[] = []
  private static nextId = 1

  static async getAll() {
    return {
      success: true as const,
      {recurso}s: this.items,
      count: this.items.length
    }
  }

  static async getById(id: number) {
    const item = this.items.find(i => i.id === id)
    if (!item) return { success: false as const, error: '{Recurso} not found' }
    return { success: true as const, {recurso}: item }
  }

  static async create(data: Omit<{Recurso}, 'id' | 'createdAt'>) {
    const item: {Recurso} = {
      id: this.nextId++,
      ...data,
      createdAt: new Date().toISOString()
    }
    this.items.push(item)
    return { success: true as const, {recurso}: item }
  }

  static async update(id: number, data: Partial<Omit<{Recurso}, 'id' | 'createdAt'>>) {
    const item = this.items.find(i => i.id === id)
    if (!item) return { success: false as const, error: '{Recurso} not found' }
    Object.assign(item, data)
    return { success: true as const, {recurso}: item }
  }

  static async delete(id: number) {
    const index = this.items.findIndex(i => i.id === id)
    if (index === -1) return { success: false as const, error: '{Recurso} not found' }
    this.items.splice(index, 1)
    return { success: true as const, message: '{Recurso} deleted' }
  }
}
```

### Template: Teste Unitário

```typescript
// tests/unit/{recurso}.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { {Recurso}Controller } from '@app/server/controllers/{recurso}.controller'

describe('{Recurso}Controller', () => {
  beforeEach(() => {
    // Reset do estado para cada teste
  })

  describe('create', () => {
    it('deve criar um {recurso} com sucesso', async () => {
      const result = await {Recurso}Controller.create({ name: 'Test' })
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.{recurso}.name).toBe('Test')
        expect(result.{recurso}.id).toBeDefined()
      }
    })
  })

  describe('getById', () => {
    it('deve retornar erro para id inexistente', async () => {
      const result = await {Recurso}Controller.getById(999)
      expect(result.success).toBe(false)
    })
  })
})
```

---

## Aliases de Import

Sempre use aliases em vez de caminhos relativos profundos:

```typescript
// Aliases disponíveis (tsconfig.json)
import { ... } from '@core/...'      // core/*
import { ... } from '@app/...'       // app/*
import { ... } from '@server/...'    // app/server/*
import { ... } from '@client/...'    // app/client/*
import { ... } from '@shared/...'    // app/shared/*
import { ... } from '@config'        // config/index.ts
import { ... } from '@config/...'    // config/*
```

---

## Comandos CLI Essenciais

```bash
# Desenvolvimento
bun run dev                  # Full-stack (tudo pela porta 3000; Vite proxied)
bun run dev --backend-only   # Somente backend
bun run dev --frontend-only  # Somente frontend

# Build
bun run build                # Build de produção
bun run start                # Executar build

# Testes
bunx vitest run              # Vitest (bun run test fica em modo watch)
bun run lint                 # Biome
bun run format               # Biome, grava a formatação
bun run typecheck:api        # tsc --noEmit (tsconfig.api-strict.json)

# Geradores
bun run cli g controller NomeController
bun run cli g route nome-rota
bun run cli g component NomeComponente
bun run cli g service NomeService
bun run cli make:live NomeComponente   # Live Component (server + client)
bun run cli make:plugin nome-plugin

# Plugins
bun run cli plugin:add nome-plugin    # Instalar com auditoria (depois registre com .use())
bun run cli plugin:list               # Listar plugins
bun run cli plugin:remove nome-plugin # Remover plugin
```

---

## Regras Críticas

### NUNCA faca

1. **Modificar `core/`** - Framework é read-only. Use plugins, app ou config
2. **Envolver Eden Treaty em wrappers** - Quebra type inference
3. **Omitir `response` ou `detail`** - A resposta não é validada nem documentada, e o teste da documentação falha
4. **Usar `process.env` diretamente** - Use o sistema de config declarativo
5. **Colocar lógica de negócio em rotas** - Use controllers/services
6. **Usar plugins sem registro explicito via .use()** - Não há auto-discovery
7. **Criar tipos manuais para respostas de API** - Eden Treaty infere automaticamente
8. **Usar imports relativos profundos** - Use path aliases (@server, @client, etc.)
9. **Armazenar dados não serializáveis no state de Live Components**
10. **Exportar `defaultState` separado** - Use `static defaultState` dentro da classe

### SEMPRE faca

1. **Trabalhar em `app/`** para código da aplicação
2. **Definir response schema por status e `detail`** em toda rota
3. **Separar rotas e controllers** - Rotas lidam com HTTP, controllers com lógica
4. **Usar `as const`** em schemas e respostas para preservar tipos literais
5. **Definir `static componentName`** em todo Live Component
6. **Definir `static defaultState`** dentro da classe do Live Component
7. **Usar `declare`** para propriedades de state (TypeScript hint)
8. **Adicionar client link** nos Live Components server-side
9. **Validar input** com schemas `t.Object()` do Elysia
10. **Retornar `{ success: true, ... }` ou `{ success: false, error }`** com o status HTTP certo
11. **Nunca pôr dado do usuário logado no HTML** da página: ela fica em cache compartilhado (ver [Page Cache](./resources/page-cache.md))
12. **Conferir login, permissão e entrada dentro de cada Server Action** - ela é um endpoint público

---

## Diagnóstico de Problemas

### Árvore de Decisão

```
Problema com tipos no frontend?
├── Verificou `error` antes de usar `data` (null em erro)?
│   ├── NÃO → if (error) return ...
│   └── SIM → Eden Treaty importado corretamente?
│       ├── NÃO → import { api } from '@client/src/lib/eden-api'
│       └── SIM → Verificar app.ts exporta o tipo da app

"bun: command not found"?
└── Instalar: curl -fsSL https://bun.sh/install | bash

400 CSRF_TOKEN_MISSING?
└── Pedido que grava precisa do token de GET /api/__csrf, ou de Authorization: Bearer sem cookie

Erro de CORS?
└── Ajustar CORS_ORIGINS no .env

Live Component não sincroniza?
├── $connected é true?
│   ├── NÃO → Verificar se a página usa <LivePage> e o valor de VITE_LIVE_TRANSPORT
│   └── SIM → componentName definido corretamente?
│       ├── NÃO → Adicionar static componentName = 'NomeClasse'
│       └── SIM → State é serializável (sem functions, Date, etc.)?

Plugin não carrega?
├── Foi importado e registrado via .use() em app/server/index.ts?
│   ├── NÃO → Importar e registrar com framework.use(meuPlugin)
│   └── SIM → Export default está correto no index.ts do plugin?
└── Plugin do npm? → Adicionar em PLUGINS_ALLOWED (erro PLUGIN_NOT_WHITELISTED)

Config não carrega?
├── Arquivo .env existe?
├── Variável de ambiente está correta?
└── Schema usa 'as const' no final?

Build falha?
├── bunx tsc --noEmit → Erros de TypeScript?
├── Imports circulares?
└── Dependência faltando? → bun install
```

---

## Contexto para Decisões

### Quando usar Live Components vs REST API

| Cenário                           | Usar                            |
| --------------------------------- | ------------------------------- |
| CRUD simples                      | REST API (routes + controllers) |
| Dados que atualizam em tempo real | Live Components                 |
| Chat, colaboração                 | Live Components + Rooms         |
| Dashboard com métricas ao vivo    | Live Components                 |
| Formulários com validação         | Live Components ($field)        |
| Upload de arquivos                | Live Upload (em partes)         |
| Formulário comum de página        | Server Action                   |
| Página de conteúdo                | Página RSC com cache            |
| API publica/integracao            | REST API                        |
| Webhook/bot externo               | REST API + Room HTTP API        |

### Quando usar setState vs acesso direto

```typescript
// 1 propriedade → acesso direto (1 STATE_DELTA)
this.count++

// Múltiplas propriedades → setState (1 STATE_DELTA total)
this.setState({ count: newCount, lastUpdated: now })

// State anterior necessário → setState com função
this.setState((prev) => ({ count: prev.count + 1 }))
```

### Organização de pastas por complexidade

**App simples:**

```
app/server/
├── controllers/   # Lógica de negócio
└── routes/        # Endpoints HTTP
```

**App complexa:**

```
app/server/
├── controllers/   # Orquestram services
├── services/      # Lógica de negócio complexa
├── repositories/  # Acesso a dados
├── routes/        # Endpoints HTTP
└── live/          # Componentes real-time
```

---

## Checklist de Qualidade

Antes de finalizar qualquer implementação, verificar:

- [ ] Todas as rotas têm `response` por status e `detail`
- [ ] Controllers retornam `{ success: true/false, ... }`
- [ ] Tipos usam `as const` onde necessário
- [ ] Nenhum arquivo em `core/` foi modificado
- [ ] Path aliases usados (sem `../../../`)
- [ ] Live Components tem `static componentName` e `static defaultState`
- [ ] `declare` usado para propriedades de state
- [ ] Erros tratados com classes de erro do framework
- [ ] `bun run dev` funciona após as mudanças
- [ ] `bunx tsc --noEmit`, `bun run lint` e `bunx vitest run` passam sem erros

---

## Documentação Complementar

Para detalhes específicos, consultar:

- **[INDEX.md](./INDEX.md)** - Hub de navegação
- **[Routes & Eden Treaty](./resources/routes-eden.md)** - APIs type-safe
- **[Controllers](./resources/controllers.md)** - Lógica de negócio
- **[Routing](./reference/routing.md)** - Páginas, layouts e navegação
- **[Page Cache](./resources/page-cache.md)** - Cache de página e de dados
- **[Server Actions](./resources/server-actions.md)** - Formulários e chamadas ao servidor
- **[Live Components](./resources/live-components.md)** - Tempo real
- **[Live Rooms](./resources/live-rooms.md)** - Multi-usuário
- **[Live Auth](./resources/live-auth.md)** - Autenticação em componentes
- **[REST Auth](./resources/rest-auth.md)** - Autenticação REST
- **[Config System](./config/declarative-system.md)** - Configuração declarativa
- **[Anti-Patterns](./patterns/anti-patterns.md)** - O que NÃO fazer
- **[CLI Commands](./reference/cli-commands.md)** - Todos os comandos
- **[Plugin Hooks](./reference/plugin-hooks.md)** - Hooks disponíveis
- **[Troubleshooting](./reference/troubleshooting.md)** - Problemas comuns
