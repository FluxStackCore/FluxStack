<div align="center">

# ⚡ FluxStack

### The Full-Stack TypeScript Framework for Real-Time Apps

_Build modern web apps with Bun, Elysia, React, and Eden Treaty_

[![npm version](https://badge.fury.io/js/create-fluxstack.svg)](https://www.npmjs.com/package/create-fluxstack)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Bun](https://img.shields.io/badge/Bun-%23000000.svg?style=flat&logo=bun&logoColor=white)](https://bun.sh)
[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=flat&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB)](https://reactjs.org/)

[Quick Start](#-quick-start) • [Features](#-key-features) • [Live Components](#-live-components) • [Documentation](#-documentation--support)

</div>

---

## ✨ Key Features

<table>
<tr>
<td width="50%">

### 🚀 **Blazing Fast**

- **Bun Runtime** - 3x faster than Node.js
- **Elysia.js** - High-performance backend
- **Vite 8** - Lightning-fast HMR

</td>
<td width="50%">

### 🔒 **Type-Safe Everything**

- **Eden Treaty** - Automatic type inference
- **End-to-End Types** - Backend to frontend
- **Zero Manual DTOs** - Types flow naturally

</td>
</tr>
<tr>
<td width="50%">

### ⚡ **Live Components**

- **Real-Time Sync** - State synchronized over SSE, WebSocket or plain HTTP
- **Reactive Proxy** - `this.state.count++` auto-syncs
- **Room System** - Multi-room real-time communication
- **Auth System** - Declarative RBAC for components

</td>
<td width="50%">

### 🎯 **Production Ready**

- **Docker Multi-Stage** - Optimized containers
- **Declarative Config** - Laravel-inspired config system
- **Plugin Security** - Whitelist-based NPM plugin safety

</td>
</tr>
</table>

---

## 🚀 Quick Start

```bash
# Create a new FluxStack app
bunx create-fluxstack my-awesome-app
cd my-awesome-app
bun run dev
```

**That's it!** Your full-stack app is running:

| Service             | URL                              |
| ------------------- | -------------------------------- |
| 🌐 **Frontend**     | http://localhost:3000            |
| ⚙️ **Backend API**  | http://localhost:3000/api        |
| 📚 **Swagger Docs** | http://localhost:3000/swagger    |
| 🩺 **Health Check** | http://localhost:3000/api/health |

### Alternative Installation

```bash
# Create in current directory
mkdir my-app && cd my-app
bunx create-fluxstack .
bun run dev
```

---

## 💎 Tech Stack

<table>
<tr>
<td align="center" width="12.5%">
<br>
<img src="https://img.shields.io/badge/Bun-000?style=for-the-badge&logo=bun&logoColor=white" alt="Bun">
<br><b>Runtime</b><br>
<sub>Bun >= 1.2</sub>
<br><br>
</td>
<td align="center" width="12.5%">
<br>
<img src="https://img.shields.io/badge/Elysia-7c3aed?style=for-the-badge&logoColor=white" alt="Elysia">
<br><b>Backend</b><br>
<sub>Elysia.js 1.4</sub>
<br><br>
</td>
<td align="center" width="12.5%">
<br>
<img src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React">
<br><b>Frontend</b><br>
<sub>React 19</sub>
<br><br>
</td>
<td align="center" width="12.5%">
<br>
<img src="https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite">
<br><b>Build</b><br>
<sub>Vite 8</sub>
<br><br>
</td>
<td align="center" width="12.5%">
<br>
<img src="https://img.shields.io/badge/Tailwind-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind">
<br><b>Styling</b><br>
<sub>Tailwind CSS 4</sub>
<br><br>
</td>
<td align="center" width="12.5%">
<br>
<img src="https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript">
<br><b>Language</b><br>
<sub>TypeScript 6</sub>
<br><br>
</td>
<td align="center" width="12.5%">
<br>
<img src="https://img.shields.io/badge/Eden-7c3aed?style=for-the-badge&logoColor=white" alt="Eden Treaty">
<br><b>API Client</b><br>
<sub>Eden Treaty 1.4</sub>
<br><br>
</td>
<td align="center" width="12.5%">
<br>
<img src="https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest">
<br><b>Testing</b><br>
<sub>Vitest 5</sub>
<br><br>
</td>
</tr>
</table>

---

## 🏗️ Architecture Overview

<div align="center">

```mermaid
graph TB
    subgraph "🎨 Frontend Layer"
        React[React 19 + Vite]
        LiveClient[Live Components Client]
        Eden[Eden Treaty]
    end

    subgraph "🔌 Communication"
        HTTP[HTTP / REST]
        WS[SSE / WebSocket / HTTP]
    end

    subgraph "⚙️ Backend Layer"
        Elysia[Elysia.js]
        Routes[API Routes]
        LiveServer[Live Components Server]
        Rooms[Room System]
    end

    React --> Eden
    Eden --> HTTP
    HTTP --> Elysia
    Elysia --> Routes
    LiveClient --> WS
    WS --> LiveServer
    LiveServer --> Rooms
```

</div>

### 📁 Project Structure

<details>
<summary><b>Click to expand directory structure</b></summary>

```bash
FluxStack/
├── 🔒 core/                    # Framework Core (Read-Only)
│   ├── framework/             # FluxStack orchestrator
│   ├── server/                # Elysia plugins, middleware, live engine
│   ├── client/                # Vite integration, Live hooks, providers
│   ├── cli/                   # CLI commands & generators
│   ├── plugins/               # Built-in plugins (Swagger, Vite, etc.)
│   ├── types/                 # Framework type definitions
│   └── utils/                 # Logger, config schema, errors
│
├── 👨‍💻 app/                     # Your Application Code
│   ├── server/                # Backend (Elysia + Bun)
│   │   ├── controllers/       # Business logic
│   │   ├── routes/            # API endpoints + schemas
│   │   ├── live/              # Live Components (server-side)
│   │   └── app.ts             # Elysia app instance (Eden Treaty export)
│   │
│   ├── client/                # Frontend (React + Vite)
│   │   └── src/
│   │       ├── components/    # React components
│   │       ├── pages/         # Route pages
│   │       ├── live/          # Live Components (client-side)
│   │       └── lib/           # Eden Treaty client
│   │
│   └── shared/                # Shared type definitions
│
├── ⚙️ config/                  # Declarative Configuration
│   ├── system/                # Config files (app, server, db, logger, etc.)
│   ├── fluxstack.config.ts    # FluxStack config
│   └── index.ts               # Centralized exports
│
├── 🔌 plugins/                 # Project Plugins (registered with `.use()`)
├── 🧪 tests/                   # Test suite (unit + integration)
├── 🤖 LLMD/                    # LLM-Optimized Documentation
└── 🐳 Dockerfile               # Multi-stage production build
```

</details>

---

## ⚡ Live Components

Real-time components with **automatic state synchronization** between server and client. Define state and logic on the server, interact with it from React. The default transport is SSE with a fallback to plain HTTP; set `VITE_LIVE_TRANSPORT=websocket` for the lowest latency.

<table>
<tr>
<td width="50%">

### 🖥️ Server Side

```typescript
// app/server/live/LiveCounter.ts
import { LiveComponent } from '@core/types/types'

export class LiveCounter extends LiveComponent<typeof LiveCounter.defaultState> {
  static componentName = 'LiveCounter'
  static publicActions = ['increment', 'decrement', 'reset'] as const
  static defaultState = { count: 0 }

  declare count: number

  async increment() {
    this.count++ // auto-syncs via Proxy
    return { success: true, count: this.count }
  }

  async decrement() {
    this.count--
    return { success: true, count: this.count }
  }

  async reset() {
    this.count = 0
    return { success: true, count: 0 }
  }
}
```

</td>
<td width="50%">

### ⚛️ Client Side

```tsx
// app/client/src/live/CounterDemo.tsx
import { Live } from '@/core/client'
import { LiveCounter } from '@server/live/LiveCounter'

export function CounterDemo() {
  const counter = Live.use(LiveCounter, {
    room: 'global-counter',
    initialState: LiveCounter.defaultState,
  })

  return (
    <div>
      <span>{counter.$state.count}</span>

      <button onClick={() => counter.increment()} disabled={counter.$loading}>
        +
      </button>

      <button onClick={() => counter.decrement()}>-</button>

      <span>{counter.$connected ? '🟢' : '🔴'}</span>
    </div>
  )
}
```

</td>
</tr>
</table>

### 🔑 Client Proxy API

The `Live.use()` hook returns a Proxy object with full access to server state and actions:

```typescript
const component = Live.use(MyComponent)

// State access
component.$state           // Full state object
component.myProp           // Direct property access via Proxy
component.$connected       // Boolean - connected to the server?
component.$loading         // Boolean - action in progress?
component.$error           // Error message or null
component.$errorCode       // Error code (e.g. 'AUTH_DENIED', 'ACTION_FAILED') or null

// Actions
await component.myAction() // Call server method (type-safe)
component.$set('key', val) // Set a single property

// Form field binding
<input {...component.$field('email', { syncOn: 'change', debounce: 500 })} />
<input {...component.$field('name', { syncOn: 'blur' })} />
await component.$sync()    // Manual sync for deferred fields

// Room events
component.$room.emit('event', data)
component.$room.on('message', handler)
```

### 🏠 Room System

Multi-room real-time communication for Live Components — users in the same room share events.

<table>
<tr>
<td width="50%">

**Server: join rooms and emit events**

```typescript
// app/server/live/ChatRoom.ts
export class ChatRoom extends LiveComponent<State> {
  static componentName = 'ChatRoom'
  static publicActions = ['joinRoom', 'sendMessage'] as const

  async joinRoom(payload: { roomId: string }) {
    await this.$room(payload.roomId).join()

    this.$room(payload.roomId).on('message:new', (msg) => {
      this.setState({
        messages: [...this.state.messages, msg],
      })
    })

    return { success: true }
  }

  async sendMessage(payload: { text: string }) {
    const message = { id: Date.now(), text: payload.text }
    this.setState({
      messages: [...this.state.messages, message],
    })
    this.$room('chat').emit('message:new', message)
    return { success: true }
  }
}
```

</td>
<td width="50%">

**HTTP API for external integrations**

```bash
# Send a message to a room via API
curl -X POST \
  http://localhost:3000/api/rooms/general/messages \
  -H "Content-Type: application/json" \
  -d '{"user": "Bot", "text": "Hello from API!"}'

# Emit a custom event to a room
curl -X POST \
  http://localhost:3000/api/rooms/tech/emit \
  -H "Content-Type: application/json" \
  -d '{
    "event": "notification",
    "data": {"type": "alert", "msg": "Deploy done!"}
  }'
```

Rooms are reachable from Live Components and through the REST API, for webhooks and bots. These routes are open in development. In production they answer **403** until you set `LIVE_API_TOKEN` and send `Authorization: Bearer <token>`.

</td>
</tr>
</table>

### 🔐 Authentication

Declarative auth for Live Components with role-based access control.

<table>
<tr>
<td width="50%">

**Server: protect components and actions**

```typescript
// app/server/live/AdminPanel.ts
export class AdminPanel extends LiveComponent<State> {
  static componentName = 'AdminPanel'
  static publicActions = ['deleteUser'] as const
  static defaultState = { users: [] }

  // Component requires admin role
  static auth = {
    required: true,
    roles: ['admin'],
  }

  // Per-action permissions
  static actionAuth = {
    deleteUser: { permissions: ['users.delete'] },
  }

  async deleteUser(payload: { userId: string }) {
    // Access user info via $auth
    console.log(`${this.$auth.session?.id} deleting user`)
    return { success: true }
  }
}
```

</td>
<td width="50%">

**Client: authenticate dynamically**

```tsx
import { useLiveComponents } from '@/core/client'

function LoginButton() {
  const { authenticated, authenticate } = useLiveComponents()

  const handleLogin = async () => {
    await authenticate({ token: 'my-jwt-token' })
    // Components auto re-mount with new auth!
  }

  return <button onClick={handleLogin}>{authenticated ? 'Logged in' : 'Login'}</button>
}
```

Components that fail with `AUTH_DENIED` automatically retry when authentication succeeds.

</td>
</tr>
</table>

---

## 🔒 Type-Safe API Development

**Eden Treaty infers types from Elysia route definitions automatically. No manual DTOs.**

<table>
<tr>
<td width="50%">

### 📝 Define Backend Route

```typescript
// app/server/routes/users.routes.ts
import { Elysia, t } from 'elysia'

export const usersRoutes = new Elysia({ prefix: '/users' }).post('/', ({ body }) => createUser(body), {
  detail: { summary: 'Create user', tags: ['Users'] }, // shown in /swagger
  body: t.Object({
    name: t.String(),
    email: t.String({ format: 'email' }),
  }),
  response: t.Object({
    success: t.Boolean(),
    user: t.Optional(
      t.Object({
        id: t.Number(),
        name: t.String(),
        email: t.String(),
      }),
    ),
  }),
})
```

</td>
<td width="50%">

### ✨ Use in Frontend (Fully Typed!)

```typescript
// app/client/src/components/UserList.tsx
import { api } from '@client/src/lib/eden-api'

// TypeScript knows all types automatically!
const { data, error } = await api.users.post({
  name: 'Ada Lovelace', // ✅ string
  email: 'ada@example.com', // ✅ string (email)
})

if (data?.user) {
  console.log(data.user.name) // ✅ string
  console.log(data.user.id) // ✅ number
}
```

</td>
</tr>
</table>

**Benefits:**

- ✅ **Zero Manual Types** — Types flow automatically from backend to frontend
- ✅ **Full Autocomplete** — IntelliSense in your IDE
- ✅ **Refactor Friendly** — Change backend schema, frontend updates automatically

---

## ⚙️ Declarative Configuration

Laravel-inspired config system with schema validation and full type inference.

```typescript
// config/system/app.config.ts
import { defineConfig, config } from '@core/config/define'

const appConfigSchema = {
  name: config.string('APP_NAME', 'FluxStack', true),
  port: config.number('PORT', 3000, true),
  env: config.enum('NODE_ENV', ['development', 'production', 'test'] as const, 'development', true),
  debug: config.boolean('DEBUG', false),
} as const

export const appConfig = defineConfig(appConfigSchema)
// appConfig.port → number, appConfig.env → "development" | "production" | "test"
```

All environment variables are validated at boot time. See [`.env.example`](.env.example) for available options.

---

## 🔌 Plugin System

Three-layer plugin architecture with security-first design:

| Layer           | Location        | Registration    | Trusted               |
| --------------- | --------------- | --------------- | --------------------- |
| 🔒 **Built-in** | `core/plugins/` | Manual `.use()` | ✅ Yes                |
| 📁 **Project**  | `plugins/`      | Manual `.use()` | ✅ Yes                |
| 📦 **NPM**      | `node_modules/` | Manual `.use()` | 🔒 Whitelist required |

There is no auto-discovery: every plugin is imported and registered with `.use()` in `app/server/index.ts`. NPM plugins are **blocked by default** (`PLUGINS_ALLOWED` whitelist). To add one safely:

```bash
bun run cli plugin:add fluxstack-plugin-auth
# Audits the package, installs it, and adds it to the whitelist
```

---

## 📜 Available Scripts

<table>
<tr>
<td width="50%">

### 🔨 Development

```bash
bun run dev             # Full-stack with hot reload
bun run dev:frontend    # Frontend only (port 5173)
bun run dev:backend     # Backend only
```

</td>
<td width="50%">

### 🚀 Production

```bash
bun run build           # Production build
bun run start           # Start production server
```

</td>
</tr>
<tr>
<td width="50%">

### 🧪 Testing & Quality

```bash
bun run test            # Run tests (Vitest)
bun run test:ui         # Vitest with browser UI
bun run test:coverage   # Coverage report
bunx tsc --noEmit       # Type check
bun run lint            # Biome
bun run test:e2e        # Browser tests (Playwright)
```

</td>
<td width="50%">

### 🛠️ CLI & Utilities

```bash
bun run cli             # CLI interface
bun run make:component  # Generate a Live Component
bun run sync-version    # Sync version across files
```

</td>
</tr>
</table>

---

## 🖼️ Rendering: RSC/SSR (default)

Pages are **React Server Components rendered on the server** (via `@vitejs/plugin-rsc`, driven by the Elysia process). Set `RSC_ENABLED=false` to fall back to a plain SPA (Vite + React Router).

- **File-based routing** — every lowercase file in `app/client/src/pages/` is a route: `index.tsx` → `/`, `blog/index.tsx` → `/blog`, `blog/[slug].tsx` → `/blog/:slug`, `docs/[...rest].tsx` → `/docs/*`. The page receives `{ params }`. Optional exports: `title`, `nav` (`false` or a label). PascalCase files are helpers, not routes. Unknown paths render the NotFound page with HTTP **404**.
- **Page cache** — public GET pages are cached server-side (production only) and served with `Cache-Control: public, s-maxage=…`. Override per page:

  ```tsx
  export const cache = false                 // never cache this route
  export const cache = { revalidate: 120 }   // custom TTL (seconds)
  export const cache = { tags: ['posts'] }   // kept until invalidated
  ```

  After changing the data on the server, call `await revalidateTag('posts')` or `await revalidatePath('/blog')` (from `@server/cache`): the stored copy is dropped and rebuilt right away, so the next visitor gets the new page. Tagged pages never expire on their own, so invalidate them in every place that changes the data. A CDN in front may keep its own copy for up to `RSC_CACHE_TTL` seconds, and the memory driver only covers the current process.

  Data can be cached with the same tags: `export const getPost = cached(fn, { key: 'post', tags: (slug) => [`post:${slug}`] })` (from `@server/cache`). Pages that read it are invalidated with it. See `LLMD/resources/page-cache.md`.

  Forms and mutations can use Server Actions (`'use server'` functions, with or without JavaScript); the page comes back updated in the same response. See `LLMD/resources/server-actions.md`.

  Requests with `Authorization` or a session cookie always bypass the shared cache (`private, no-store`); responses are sent with `Vary: Cookie, Authorization`. Storage is pluggable: `setRscCacheDriver(driver)` in `app/server/index.ts`.
- **Pages rendered at build time** — `bun run build` renders every fixed-path page, plus dynamic ones that export `staticParams`. A page that fails breaks the build; opt out with `export const prerender = false` or `RSC_PRERENDER=false`.
- **Interactive / Live pages** — server components ship 0 JS. For client interactivity mark the component `'use client'`; wrap pages that use Live Components in `<LivePage>`: the HTML ships with the component's initial state, then it connects. `<LivePage ssr={false}>` or `<ClientOnly>` for browser-only widgets.

---

## 🔀 Frontend Routes

Default routes included in the demo app (file-based, from `app/client/src/pages/`):

| Route             | Page                                            |
| ----------------- | ----------------------------------------------- |
| `/`               | Home                                            |
| `/counter`        | Live Counter                                    |
| `/form`           | Live Form                                       |
| `/shared-counter` | Shared Counter (Live Room)                      |
| `/room-chat`      | Room Chat                                       |
| `/ping-pong`      | Ping Pong                                       |
| `/auth`           | Auth Demo                                       |
| `/blog`           | Blog (page cache, comments with Server Actions) |
| `/entrar`         | Login and sign-up with Server Actions           |

---

## 🔧 Environment Variables

Copy `.env.example` to `.env` and adjust as needed:

```bash
cp .env.example .env
```

<details>
<summary><b>Key variables</b></summary>

| Variable                            | Default                         | Description                                            |
| ----------------------------------- | ------------------------------- | ------------------------------------------------------ |
| `PORT`                              | `3000`                          | Backend server port                                    |
| `HOST`                              | `localhost`                     | Server host                                            |
| `VITE_PORT`                         | `5173`                          | Vite dev server port                                   |
| `NODE_ENV`                          | `development`                   | Environment                                            |
| `LOG_LEVEL`                         | `info`                          | Logging level                                          |
| `CORS_ORIGINS`                      | `localhost:3000,localhost:5173` | Allowed CORS origins                                   |
| `SWAGGER_ENABLED`                   | `true`                          | Enable Swagger UI                                      |
| `SWAGGER_PATH`                      | `/swagger`                      | Swagger UI path                                        |
| `RSC_ENABLED`                       | `true`                          | RSC/SSR pages; `false` = SPA                           |
| `RSC_PRERENDER`                     | `true`                          | Render pages during `bun run build`                    |
| `JWT_SECRET` / `APP_SESSION_SECRET` | `change-me` / empty             | **Required in production** — boot fails with defaults  |
| `TRUST_PROXY`                       | `false`                         | Read `X-Forwarded-For` only behind a trusted proxy     |
| `DEV_AUTH_ENABLED`                  | `true`                          | Demo Live auth tokens (never registered in production) |

See [`.env.example`](.env.example) for the full list.

</details>

---

## 🐳 Docker

```bash
# Build
docker build -t fluxstack-app .

# Run
docker run --env-file .env -p 3000:3000 fluxstack-app   # needs JWT_SECRET and APP_SESSION_SECRET
```

The Dockerfile uses a multi-stage build with `oven/bun:1.4-alpine` and runs as a non-root user.

---

## 🤔 Why FluxStack?

<table>
<tr>
<th>Feature</th>
<th>FluxStack</th>
<th>Next.js</th>
<th>T3 Stack</th>
</tr>
<tr>
<td><b>Runtime</b></td>
<td>✅ Bun (3x faster)</td>
<td>❌ Node.js</td>
<td>❌ Node.js</td>
</tr>
<tr>
<td><b>Backend</b></td>
<td>✅ Elysia (ultra-fast)</td>
<td>⚠️ API Routes</td>
<td>✅ tRPC</td>
</tr>
<tr>
<td><b>Type Safety</b></td>
<td>✅ Eden Treaty (auto)</td>
<td>⚠️ Manual types</td>
<td>✅ tRPC</td>
</tr>
<tr>
<td><b>Real-Time</b></td>
<td>✅ Live Components built-in</td>
<td>⚠️ Third-party</td>
<td>⚠️ Third-party</td>
</tr>
<tr>
<td><b>API Docs</b></td>
<td>✅ Auto-generated Swagger</td>
<td>❌ Manual</td>
<td>❌ Manual</td>
</tr>
<tr>
<td><b>Config System</b></td>
<td>✅ Declarative + validation</td>
<td>⚠️ Manual</td>
<td>⚠️ Manual</td>
</tr>
<tr>
<td><b>Docker</b></td>
<td>✅ Multi-stage ready</td>
<td>⚠️ Manual</td>
<td>⚠️ Manual</td>
</tr>
</table>

---

## ⚙️ Requirements

<table>
<tr>
<td width="50%">

### 📦 System Requirements

- **Bun** >= 1.2.0 (required runtime; tested on 1.4)
- **Git** (for version control)
- Linux, macOS, or Windows

</td>
<td width="50%">

### 📥 Install Bun

**macOS / Linux:**

```bash
curl -fsSL https://bun.sh/install | bash
```

**Windows:**

```powershell
powershell -c "irm bun.sh/install.ps1 | iex"
```

</td>
</tr>
</table>

> ⚠️ **Important**: FluxStack requires Bun. Node.js is not supported as a runtime.

---

## 📚 Documentation & Support

<table>
<tr>
<td width="33%">

### 📖 Documentation

- [LLMD Index](./LLMD/INDEX.md) — Navigation hub
- [Framework Lifecycle](./LLMD/core/framework-lifecycle.md)
- [Live Components](./LLMD/resources/live-components.md)
- [Live Auth](./LLMD/resources/live-auth.md)
- [Live Rooms](./LLMD/resources/live-rooms.md)
- [Page Cache](./LLMD/resources/page-cache.md)
- [Server Actions](./LLMD/resources/server-actions.md)
- [Routes & Eden Treaty](./LLMD/resources/routes-eden.md)
- [CLI Reference](./LLMD/reference/cli-commands.md)
- [Troubleshooting](./LLMD/reference/troubleshooting.md)

</td>
<td width="33%">

### 💬 Community

- [GitHub Issues](https://github.com/MarcosBrendonDePaula/FluxStack/issues)
- [Discussions](https://github.com/MarcosBrendonDePaula/FluxStack/discussions)
- [Repository](https://github.com/MarcosBrendonDePaula/FluxStack)

</td>
<td width="33%">

### 🔄 Upgrading

```bash
bunx create-fluxstack@latest
```

</td>
</tr>
</table>

---

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Commit your changes (`git commit -m 'Add my feature'`)
4. Push to the branch (`git push origin feature/my-feature`)
5. Open a Pull Request

Please open an [issue](https://github.com/MarcosBrendonDePaula/FluxStack/issues) first to discuss larger changes.

---

## 📄 License

[MIT](LICENSE) - Marcos Brendon De Paula

---

<div align="center">

**Made with ❤️ by the FluxStack Team**

_Star ⭐ this repo if you find it helpful!_

[![GitHub Repo](https://img.shields.io/badge/GitHub-FluxStack-blue?style=for-the-badge&logo=github)](https://github.com/MarcosBrendonDePaula/FluxStack)
[![npm](https://img.shields.io/badge/npm-create--fluxstack-red?style=for-the-badge&logo=npm)](https://www.npmjs.com/package/create-fluxstack)

[Report Bug](https://github.com/MarcosBrendonDePaula/FluxStack/issues) · [Request Feature](https://github.com/MarcosBrendonDePaula/FluxStack/issues) · [Contribute](https://github.com/MarcosBrendonDePaula/FluxStack/pulls)

</div>
