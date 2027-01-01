# FluxStack LLM Documentation

**Version:** 1.28.0 | **Framework:** Bun + Elysia + React (RSC) + Eden Treaty | **Live:** @fluxstack/live 0.15.0

Internals, checked in the code: [`../specs/`](../specs/README.md) (app and framework) and [`../../fluxstack-live/specs/`](../../fluxstack-live/specs/README.md) (Live Components).

`@core/...` in the guides is the framework: `node_modules/fluxstack/...` in a project, `core/...` in the framework repository.

## Quick Navigation

**AI Agent?** → [agent.md](agent.md) - Guia completo para agentes de IA
**First Time?** → [guides/tutorial.md](guides/tutorial.md) - Do zero ao deploy, passo a passo
**Coming From Next.js?** → [guides/vindo-do-next.md](guides/vindo-do-next.md)
**How It Starts and Serves?** → [core/framework-lifecycle.md](core/framework-lifecycle.md)
**Creating Pages?** → [reference/routing.md](reference/routing.md)
**Caching Pages or Data?** → [resources/page-cache.md](resources/page-cache.md)
**Several Languages?** → [resources/i18n.md](resources/i18n.md)
**Markdown Pages (docs, blog)?** → [resources/mdx.md](resources/mdx.md)
**Redirects, Closed Areas, Response Headers?** → [resources/request-rules.md](resources/request-rules.md)
**Forms Without a Route?** → [resources/server-actions.md](resources/server-actions.md)
**Creating Routes?** → [resources/routes-eden.md](resources/routes-eden.md)
**REST API Auth?** → [resources/rest-auth.md](resources/rest-auth.md)
**Forgot Password, E-mail Confirmation, First Admin?** → [resources/account-emails.md](resources/account-emails.md)
**Login With Google or GitHub?** → [resources/social-login.md](resources/social-login.md)
**Using MUI, shadcn/ui, TanStack Query, axios...?** → [resources/libraries.md](resources/libraries.md)
**Database, Accounts That Stay?** → [resources/database.md](resources/database.md)
**E-mail, Cron, Work After the Response?** → [resources/background-jobs.md](resources/background-jobs.md)
**Publishing the Site?** → [resources/deploy.md](resources/deploy.md)
**More Than One Server?** → [resources/several-servers.md](resources/several-servers.md)
**Metrics, Errors, Request Id?** → [resources/monitoring.md](resources/monitoring.md)
**Live Components Auth?** → [resources/live-auth.md](resources/live-auth.md)
**Real-time Rooms?** → [resources/live-rooms.md](resources/live-rooms.md) (Typed LiveRoom + untyped, password rooms, directory)
**Debugging Logs?** → [resources/live-logging.md](resources/live-logging.md)
**Config Issues?** → [config/declarative-system.md](config/declarative-system.md)
**Plugin Development?** → [resources/plugins-external.md](resources/plugins-external.md)
**Reading a Dev Error?** → [reference/dev-errors.md](reference/dev-errors.md)
**Errors?** → [reference/troubleshooting.md](reference/troubleshooting.md)

## Start Here

- [Tutorial](guides/tutorial.md) - Um mural de recados, do `create-fluxstack` ao Docker: banco, página, formulário, login, API, tempo real, teste
- [Vindo do Next.js](guides/vindo-do-next.md) - O que muda de nome, o que não existe aqui e a migração de um projeto pequeno

## Core Concepts

- [Framework Lifecycle](core/framework-lifecycle.md) - Startup, request handling, shutdown
- [Plugin System](core/plugin-system.md) - Architecture, hooks, load order
- [Build System](core/build-system.md) - Dev vs production builds

## Configuration

- [Declarative System](config/declarative-system.md) - defineConfig, validation, types
- [Environment Variables](config/environment-vars.md) - Complete reference
- [Runtime Reload](config/runtime-reload.md) - Reload config without restarting

## Creating Resources

- [Routes with Eden Treaty](resources/routes-eden.md) - Type-safe API routes
- [Controllers & Services](resources/controllers.md) - Business logic patterns
- [Live Components](resources/live-components.md) - Real-time components over SSE, WebSocket or HTTP
- [Database](resources/database.md) - `initAuth({ provider, sessionStore })`, SQLite or Postgres ready to use, migrations, backup
- [Background Jobs](resources/background-jobs.md) - `after()`, `defineJob()`: queue, retries, cron
- [Deploy](resources/deploy.md) - Docker, Coolify, Railway, Render, Fly.io: volumes, health check, secrets
- [Monitoring](resources/monitoring.md) - `/api/ready`, `/api/metrics`, request id, JSON logs, slow routes, `onError()`
- [REST Auth](resources/rest-auth.md) - Session & Token guards, middleware, rate limiting
- [Account e-mails](resources/account-emails.md) - "Esqueci a senha", confirmar e-mail, cadastro fechado, `make:admin`
- [Social login](resources/social-login.md) - Google e GitHub com `openid-client`, na mesma sessão
- [Live Auth](resources/live-auth.md) - Authentication for Live Components
- [Live Rooms](resources/live-rooms.md) - Typed rooms (LiveRoom), password protection, room directory, untyped rooms
- [Live Logging](resources/live-logging.md) - Per-component logging control
- [Live Upload](resources/live-upload.md) - Chunked file upload
- [Live Binary Delta](resources/live-binary-delta.md) - High-frequency binary state sync
- [External Plugins](resources/plugins-external.md) - Plugin development
- [Routing (file-based RSC)](reference/routing.md) - Pages, layouts, special screens, navigation, SPA mode
- [Page & Data Cache](resources/page-cache.md) - `cached`, `cachedComponent`, `revalidateTag`, `personal` (parte de cada pessoa numa página guardada)
- [Several languages](resources/i18n.md) - Endereço por idioma, textos tipados, hreflang
- [Markdown pages (MDX)](resources/mdx.md) - Documentação, blog e termos em `.mdx`, com código colorido no build
- [Bibliotecas](resources/libraries.md) - shadcn/ui, MUI, Mantine, TanStack Query, axios, Drizzle, Sentry...
- [Regras de pedido](resources/request-rules.md) - `defineProxy`: redirecionar, responder antes da página, cabeçalhos
- [Server Actions](resources/server-actions.md) - Formulários e chamadas ao servidor sem criar rota

## Patterns & Rules

- [Project Structure](patterns/project-structure.md) - Folder organization
- [Type Safety](patterns/type-safety.md) - Eden Treaty type flow
- [Anti-Patterns](patterns/anti-patterns.md) - What NOT to do

## Reference

- [CLI Commands](reference/cli-commands.md) - Complete command reference
- [Plugin Hooks](reference/plugin-hooks.md) - All available hooks
- [Troubleshooting](reference/troubleshooting.md) - Common issues

## Critical Rules

**NEVER:**

- Modify files in `node_modules/fluxstack/` (the next install undoes it). Use a plugin or an option; as a last resort, `bun patch fluxstack`
- Wrap Eden Treaty in custom functions
- Omit `response` or `detail` in routes
- Put data of the logged-in user in the HTML of a cached page (it is shared). The screen asks for it afterwards (`useSessionUser`);
  for a page rendered for each person, declare `export const cache = false` ([how](resources/page-cache.md#página-por-pessoa))

**ALWAYS:**

- Work in `app/` directory
- Use native Eden Treaty: `const { data, error } = await api.users.get()`
- Define shared types in `app/shared/`
- Run `bun run dev` after changes

## Maintenance

- [MAINTENANCE.md](MAINTENANCE.md) - How to update this documentation
