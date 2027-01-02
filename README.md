<div align="center">

# ⚡ FluxStack

**Write a class on the server. Use it like a hook in React. Every open tab stays in sync.**

[![npm](https://img.shields.io/npm/v/create-fluxstack)](https://www.npmjs.com/package/create-fluxstack)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/FluxStackCore/FluxStack/blob/main/LICENSE)

**[Documentation and live demos](https://fluxstack.marcosbrendon.com/en)** · [em português](https://fluxstack.marcosbrendon.com)

[Start](#start) · [Tutorial](./LLMD/guides/tutorial.md) · [A live poll in three files](#a-live-poll-in-three-files) · [What you get](#what-you-get) · [Production](#production) · [Guides](#guides)

</div>

FluxStack is a full-stack TypeScript framework for [Bun](https://bun.sh). [Elysia](https://elysiajs.com) runs the API, React 19 pages are rendered on the server, and **Live Components** take care of everything that has to change on screen while people are watching.

It all lives in one project, on one port, with types that travel from the server to the button.

## Start

You need [Bun](https://bun.sh/docs/installation) 1.4 or newer.

```bash
bunx create-fluxstack my-app
cd my-app
bun run dev
```

| Open this                          | To see                                                  |
| ---------------------------------- | ------------------------------------------------------- |
| <http://localhost:3000>            | The demo app: counters, chat, forms, login, a blog      |
| <http://localhost:3000/swagger>    | Every API route, documented, with a button to try it    |
| <http://localhost:3000/api/ready>  | The endpoint your platform calls before sending visitors |

The generator asks how to render: server-rendered pages (the default) or a plain SPA. Skip the question with `--mode ssr` or `--mode spa`; without a terminal (CI, a coding agent) it does not ask and uses `ssr`. Use `.` as the name to create the project in the current folder; `--no-install` and `--no-git` do what they say.

Accounts and sessions live in memory unless you ask for a database: `bunx create-fluxstack my-app --db sqlite` keeps them in a file, with nothing to install, and `--db postgres` keeps them in the Postgres of `DATABASE_URL`, for more than one server.

`--empty` leaves the demos out: you get a home page, the login API and the health routes. In a project that already has them, they are yours to delete: [starting from an empty app](./LLMD/patterns/project-structure.md#starting-from-an-empty-app).

## A live poll in three files

Coffee or tea? Everyone votes, everyone sees the numbers move.

**1. The server owns the state.** Changing a field is all it takes to sync it.

```ts
// app/server/live/LivePoll.ts
import { LiveComponent } from '@core/types/types'

export class LivePoll extends LiveComponent<typeof LivePoll.defaultState> {
  static componentName = 'LivePoll'
  static singleton = true // one instance, shared by everyone
  static publicActions = ['voteCoffee', 'voteTea'] as const // all a browser may call
  static updatableFields = [] as const // fields the browser may write: none
  static defaultState = { coffee: 0, tea: 0 }

  voteCoffee() {
    this.state.coffee++
  }

  voteTea() {
    this.state.tea++
  }
}
```

**2. The screen uses it like any hook.**

```tsx
// app/client/src/live/Poll.tsx
'use client'
import { Live } from '@/core/client'
import { LivePoll } from '@server/live/LivePoll'

export function Poll() {
  const poll = Live.use(LivePoll)

  return (
    <div>
      <button disabled={!poll.$ready} onClick={() => poll.voteCoffee()}>
        Coffee: {poll.$state.coffee}
      </button>
      <button disabled={!poll.$ready} onClick={() => poll.voteTea()}>
        Tea: {poll.$state.tea}
      </button>
    </div>
  )
}
```

**3. The file name is the route.**

```tsx
// app/client/src/pages/poll.tsx
import { LivePage } from '../framework/LivePage'
import { Poll } from '../live/Poll'

export default function PollPage() {
  return (
    <LivePage title="Coffee or tea?">
      <Poll />
    </LivePage>
  )
}
```

Open `/poll` in two browsers and vote.

There is no endpoint, no `fetch`, no socket code and no client store in there. What happened:

- **Only the changed field travels.** `coffee++` sends the new `coffee`, not the whole state.
- **The types are the server's.** Misspell `voteCoffee` in the button and TypeScript complains.
- **Your logic stays home.** The browser bundle receives the component name, its initial state and the list of actions, never the body of the methods.
- **The first HTML already has the button in it.** The page is rendered on the server with the initial state (`Coffee: 0`); the current count arrives as soon as the browser connects.

Drop `static singleton` and each visitor gets a private copy. Want something in between, like one state per chat or per match? That is a [room](./LLMD/resources/live-rooms.md).

This poll lives in memory and starts over when the last visitor leaves. To keep the votes, save them in the action, with the database client of your choice.

## What you get

**Real time**

- Live Components over SSE, falling back to plain HTTP when a network gets in the way. Set `VITE_LIVE_TRANSPORT=websocket` when latency matters most: games, live cursors.
- Typed rooms with their own state, events and private data, plus chunked uploads and form fields that sync as you type.
- Dropped connections come back on their own and pick up from the last state.
- Login, roles and permissions declared on the class: `static auth = { required: true, roles: ['admin'] }`.

**Pages**

- React Server Components with a route per file: `blog/[slug].tsx` answers `/blog/:slug`. Layouts, loading, error and not-found screens per folder.
- A page cache you invalidate by tag, so the next visitor gets the new version. It is kept in memory; `setRscCacheDriver()` in `app/server/index.ts` plugs in another storage.
- A personal part inside a cached page: `personal('cart', async () => ...)` renders for each visitor and is sent at the end of the same response, while the page itself comes straight from the cache (what Next calls Partial Prerendering).
- Pages for whoever is signed in: with `export const cache = false`, `currentUser()`, cookies and the query are available while rendering.
- Server Actions for forms, with or without JavaScript in the browser.
- Pages with a fixed address are generated by `bun run build`.
- `<Image>` sends each screen the size it needs, once you add `sharp` to the project.

**API**

- Elysia routes validated by schema. [Eden Treaty](https://elysiajs.com/eden/overview) turns them into a typed client, with no code generation.
- Session or bearer token login, with a limit on attempts, and Swagger for all of it.
- Forgot password, e-mail confirmation, and change of e-mail and password, with the screens ready. You write the function that sends: [accounts](./LLMD/resources/account-emails.md).

**Around it**

- Configuration declared in `config/` and checked at boot: a bad value stops the server and says which one.
- Plugins you register by hand, in one file. Nothing loads itself from `node_modules`.
- Vite 8, Tailwind CSS 4 and Biome, already configured.

### A page with a form

```tsx
// app/client/src/pages/quotes/index.tsx
import { getQuotes } from '@server/quotes'
import { addQuote } from './actions'

export const title = 'Quotes'
export const cache = { tags: ['quotes'] } // kept until someone invalidates it

export default async function QuotesPage() {
  const quotes = await getQuotes() // on the server: call your data directly
  return (
    <>
      <ul>
        {quotes.map((quote) => (
          <li key={quote.id}>{quote.text}</li>
        ))}
      </ul>
      <form action={addQuote}>
        <input name="text" />
        <button>Add</button>
      </form>
    </>
  )
}
```

```ts
// app/client/src/pages/quotes/actions.ts
'use server'
import { parseInput, t } from '@server/action'
import { revalidateTag } from '@server/cache'
import { saveQuote } from '@server/quotes'

export async function addQuote(form: FormData) {
  // A Server Action is a public endpoint: check the input (and the user) in here.
  const input = parseInput(t.Object({ text: t.String({ minLength: 1, maxLength: 280 }) }), form)
  if (!input.ok) return
  await saveQuote(input.data.text)
  await revalidateTag('quotes') // the response already brings the updated page
}
```

`@server/quotes` is your own module, in `app/server/quotes.ts`.

### A typed API

```ts
// app/server/routes/greeting.routes.ts, added with .use(greetingRoutes) in routes/index.ts
import { Elysia, t } from 'elysia'

export const greetingRoutes = new Elysia({ prefix: '/greeting' }).get(
  '/:name',
  ({ params }) => ({ text: `Hello, ${params.name}!` }),
  {
    params: t.Object({ name: t.String() }),
    response: t.Object({ text: t.String() }),
    detail: { summary: 'Greet someone', description: 'Says hello.', tags: ['Greeting'] },
  },
)
```

```ts
// anywhere in app/client
import { api } from '@client/src/lib/eden-api'

const { data, error } = await api.greeting({ name: 'Ada' }).get()
if (error) throw error
console.log(data.text) // string, inferred from the route
```

## Your project

```
my-app/
├── app/
│   ├── client/src/
│   │   ├── pages/       one file per route
│   │   └── live/        React side of the Live Components
│   ├── server/
│   │   ├── live/        Live Components, and rooms in live/rooms/
│   │   ├── routes/      API routes
│   │   ├── auth/        login, guards, users
│   │   └── index.ts     where plugins are registered
│   └── shared/          types used by both sides
├── config/              typed configuration, read from .env
└── plugins/             your own plugins
```

The framework is the `fluxstack` package, published as TypeScript. When something surprises you, the answer is one "go to definition" away. To change what it does, use a plugin or an option; as a last resort, `bun patch fluxstack`.

## Commands

| Command                       | What it does                                              |
| ----------------------------- | --------------------------------------------------------- |
| `bun run dev`                 | Pages, API and hot reload on port 3000 (`--port` changes) |
| `bun run dev:backend`         | API and Live Components only                              |
| `bun run dev:frontend`        | Vite only, on port 5173. For SPA projects                 |
| `bun run build`               | Production build in `dist/`, with the generated pages     |
| `bun run start`               | Runs that build                                           |
| `bun run make:live Chat`      | A new Live Component, server and client                   |
| `bun run cli help`            | Everything else: routes, controllers, plugins             |
| `bun run cli upgrade`         | Updates the project to a newer FluxStack, in a branch     |
| `bun run lint`                | Biome (`bun run format` writes the formatting)            |
| `bunx tsc --noEmit`           | Type check                                                |

## Updating an existing project

A fix (1.27.1) is a package update, and no file of your project changes:

```bash
bun update fluxstack
```

A new version (1.28) may also change the files your project started from: `app/`, `config/`, `vite.config.ts`. With everything committed, inside the project:

```bash
bunx create-fluxstack@latest upgrade --dry-run   # what would change; writes nothing
bunx create-fluxstack@latest upgrade             # updates, in a new branch
```

It works from version 1.20 on, with or without the original Git history. In projects from 1.26 on, `bun run cli upgrade` does the same.

Those files are yours, so bringing the new ones is a merge. The command creates your version again from npm, compares it with your project to find what you changed, and brings only what changed in the new version. Then it installs, checks the types, runs the tests and the build, and prints how to accept the branch or give up.

- **Yours stays:** your files, your changes, your dependencies, your `bun.lock`, and the demos you deleted. `.env` is never touched: the command lists the variables that are new in `.env.example`.
- **You decide:** lines that both sides changed, and framework files you had changed. It stops, lists them, and `--continue` goes on after you solve them.
- **From 1.26 or older, `core/` leaves the project:** the framework becomes the `fluxstack` package, and `@core/...` keeps working. If you had changed a file there, the command shows your change and where it can go: a plugin, a `.env` option or, as a last resort, `bun patch fluxstack`. Giving up brings the folder back. [Details](./LLMD/reference/cli-commands.md#upgrade).
- **Read the list it prints:** the changes between the two versions that may ask something of you, from the [changelog](./CHANGELOG.md).

## Security notices

Once a day, `bun run dev` and `bun run build` ask npm if a dependency has a known vulnerability and print what to update. Nothing waits for the answer, being offline is fine, and `bun run start` never asks.

What leaves your machine is the name and version of the packages in `bun.lock` that came from the public npm registry, sent to that registry. Names of workspaces, folders, Git dependencies and packages from another registry are not sent. A private package hosted on npmjs.com itself is on the list, because npm is where it came from. `SECURITY_CHECK=false` in `.env` turns it off; it is also off when `CI` is set, where `bun audit` fits better (but `bun audit` may send npm the names of packages from a private registry the machine has no configuration for).

## Production

```bash
bun run build
bun run start
```

**From Git (Coolify, Railway, Render, Fly.io, or `docker build` on your server).** The `Dockerfile` in the root installs, builds and keeps only what runs:

```bash
docker build -t my-app .
docker run -p 3000:3000 -v data:/app/data -v uploads:/app/uploads --env-file .env.production my-app
```

The settings of each platform, volumes and build-time variables are in [the deploy guide](./LLMD/resources/deploy.md).

**From a build you already have.** The build also writes a `Dockerfile` and a `docker-compose.yml` to `dist/`:

```bash
cd dist
docker compose up --build
```

Compose reads `dist/.env`, a copy of your `.env` made by the build. It holds your secrets, so keep the folder private; the file does not go into the image.

**Serve it over HTTPS.** In production the login cookie is `Secure`, and browsers drop it on plain `http://` (except on `localhost`). Behind a proxy that does the TLS, also set `TRUST_PROXY=true`.

Variables you are likely to touch:

| Variable              | Default                                         | Why you would change it                                                             |
| --------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| `PORT`                | `3000`                                          | Another port                                                                        |
| `LIVE_STATE_SECRET`   | random at each start                            | Set it so that open Live Components keep their state across a deploy (`openssl rand -hex 32`) |
| `CORS_ORIGINS`        | `http://localhost:3000`,`http://localhost:5173` | Sites on other domains that call your API                                           |
| `TRUST_PROXY`         | `false`                                         | `true` behind a proxy you control, to read the visitor's real IP; `2` with two in a row (Cloudflare and nginx) |
| `SWAGGER_ENABLED`     | on in development                               | `true` publishes `/swagger` in production; add `SWAGGER_AUTH_ENABLED` and a password |
| `MAX_REQUEST_BODY_BYTES` | `10485760`                                   | Larger uploads through your own routes                                              |
| `SHUTDOWN_TIMEOUT_MS` | `8000`                                          | How long a deploy waits for requests in progress                                    |
| `AUTH_REGISTRATION`   | `open`                                          | `closed` when nobody should sign up. `bun run cli make:admin <email>` creates the first account |
| `LIVE_API_TOKEN`      | empty                                           | Opens `/api/rooms/*` and `/api/live/stats` to your bots and webhooks                |
| `MONITORING_TOKEN`    | empty                                           | Opens `/api/metrics` (Prometheus) and `/api/jobs` to your monitoring                |
| `LOG_FORMAT`          | `pretty`                                        | `json` for a log collector                                                          |
| `VITE_LIVE_TRANSPORT` | `sse`                                           | `websocket` for the lowest latency                                                  |
| `HTTP_COMPRESSION`    | `true`                                          | `false` when nginx or a CDN in front should compress. Leaving it on is safe: a proxy passes on what is already compressed |
| `RSC_ENABLED`         | `true`                                          | `false` turns the app into an SPA                                                   |
| `APP_URL`             | empty                                           | Public address of the site, for canonical links, social previews, `/sitemap.xml` and the links sent by e-mail |
| `APP_LANG`            | `pt-BR`                                         | Language of the pages (`<html lang>`). For a site in [several languages](./LLMD/resources/i18n.md), add `app/client/src/messages/` |
| `RSC_PRERENDER`       | `true`                                          | `false` when the build cannot reach your database                                   |
| `RSC_CACHE_TTL`       | `60`                                            | Seconds a CDN in front may keep a page after you invalidate it                      |

All of them are in [Environment variables](./LLMD/config/environment-vars.md).

## Security

On by default:

- **CSRF tokens** on every request that writes. The typed client and the Swagger page send them for you; a request with `Authorization: Bearer` and no cookie does not need one.
- **Nothing is callable by accident.** A Live Component method not listed in `publicActions` cannot be reached from a browser.
- **No personal data in shared HTML.** A page is rendered without the visitor's cookie, `Authorization` or query, so the stored copy is the same for everyone; the screen asks who you are afterwards. A page that declares `export const cache = false` is rendered for each visitor and never stored. Without it, reading the user while rendering is an error, not a leak.
- **Security headers** on every answer, with HSTS on HTTPS visits. To let another page embed the site, set `SECURITY_FRAME_OPTIONS`.
- **Production closes what development leaves open.** `/api/rooms/*` and `/api/live/stats` answer 403 until you set `LIVE_API_TOKEN`, `/api/metrics` and `/api/jobs` until you set `MONITORING_TOKEN`, and the demo tokens are never registered.

Up to you:

- The browser writes a field of the state only when the component lists it in `updatableFields`. Check that every field listed there is safe to come from outside.
- Every function exported from a `'use server'` file is a public endpoint. Check login, permission and input inside it.

## Before you commit to it

- **Accounts, sessions and queued background jobs are kept in memory** and vanish on restart, unless the project was created with `--db sqlite` or `--db postgres`. Any other database works with `initAuth({ provider, sessionStore })`: [Database](./LLMD/resources/database.md).
- **One server is the supported setup.** Running several with Redis is [experimental](https://github.com/FluxStackCore/fluxstack-live/tree/main/packages/redis#readme), and rooms do not cross instances yet.
- **Bun only.** The server does not run on Node.js. If that is what you have, the Live Components work [on their own](https://github.com/FluxStackCore/fluxstack-live#readme) with Express or Fastify.

## New in 1.28

- **One package for real time:** the project asks for `@fluxstack/live`, and each part is an entry of it, such as `@fluxstack/live/react`. It used to be four packages that could end up in different versions. [`upgrade`](./LLMD/reference/cli-commands.md#upgrade) changes the imports in your code.
- **React and Vue on the same engine:** a fix in reconnecting or changing rooms now reaches both.

Since 1.23:

- **The framework left your project.** It is the `fluxstack` package, in `node_modules`: a fix arrives with `bun update fluxstack`, without touching any of your files.
- **Faster builds:** about half the time of 1.26 with Bun 1.4.
- **Accounts that are finished:** forgot password, e-mail confirmation, changing password and e-mail, closed sign-up. The screens come with the project.
- **A real database:** SQLite or Postgres (`--db sqlite`, `--db postgres`), with migrations and background jobs.
- **Cached pages for logged-in people too:** the page leaves at once, and [`personal()`](./LLMD/resources/page-cache.md) fills in what belongs to each person in the same response.
- **Smaller pages:** in the project we measured, a first visit went from 506 to 121 KB.
- **Deploying:** a `Dockerfile` that builds straight from Git, `/api/ready`, and switching versions without dropping visitors.
- **Real time:** who is in a room, long lists that send only the item that changed, and components closed to browser writes by default.

Also: sites in several languages, `<Image>`, `<Script>`, typed links, request rules, `--empty` projects, metrics, and `upgrade` to update a project you already have.

Coming from an older version? Read the [changelog](./CHANGELOG.md) first: some defaults got stricter.

## Guides

| I want to                          | Read                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Build a small app, start to deploy | [Tutorial](./LLMD/guides/tutorial.md) (in Portuguese)                                                        |
| Move from Next.js                  | [Coming from Next.js](./LLMD/guides/vindo-do-next.md) (in Portuguese)                                        |
| Build something in real time       | [Live Components](./LLMD/resources/live-components.md), [rooms](./LLMD/resources/live-rooms.md)              |
| Keep accounts and data             | [Database](./LLMD/resources/database.md)                                                                    |
| Protect it                         | [Live auth](./LLMD/resources/live-auth.md), [REST auth](./LLMD/resources/rest-auth.md)                       |
| Create pages and cache them        | [Routing](./LLMD/reference/routing.md), [page and data cache](./LLMD/resources/page-cache.md)                |
| Handle forms without an API route  | [Server Actions](./LLMD/resources/server-actions.md)                                                         |
| Write API routes                   | [Routes and Eden Treaty](./LLMD/resources/routes-eden.md)                                                    |
| Send e-mail, run cron, retry       | [Background jobs](./LLMD/resources/background-jobs.md)                                                       |
| Redirect, close an area, headers   | [Request rules](./LLMD/resources/request-rules.md)                                                           |
| Watch it in production             | [Metrics, request id, errors](./LLMD/resources/monitoring.md)                                                |
| Receive files                      | [Live upload](./LLMD/resources/live-upload.md)                                                               |
| Configure and extend               | [Configuration](./LLMD/config/declarative-system.md), [plugins](./LLMD/resources/plugins-external.md)        |
| Find a command or fix an error     | [CLI](./LLMD/reference/cli-commands.md), [troubleshooting](./LLMD/reference/troubleshooting.md)              |
| Understand how it works inside     | [Specs](./specs/README.md)                                                                                   |

Some guides are in Portuguese. The [index](./LLMD/INDEX.md) has them all, and new projects come with a `CLAUDE.md` that gives AI assistants a map of the code.

## Contributing

Issues and pull requests are welcome at [FluxStackCore/FluxStack](https://github.com/FluxStackCore/FluxStack/issues). For a larger change, open an issue first so we can agree on the direction. [Contributing](./CONTRIBUTING.md) has the details, [Versions](./VERSIONS.md) says what an update may ask of you, and a security problem goes through [a private report](./SECURITY.md), never an issue. In the repository, `bunx vitest run` runs the tests and `bun run test:e2e` runs them in a browser.

## License

[MIT](./LICENSE), by Marcos Brendon De Paula.
