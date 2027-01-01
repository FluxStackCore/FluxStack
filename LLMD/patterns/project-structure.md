# Project Structure

**Version:** 1.26.0 | **Updated:** 2026-12-27

## Quick Facts

- The framework is the `fluxstack` package, in `node_modules/`, imported as `@core/*`: read it, do not modify it
- `app/` contains all user application code
- `config/` holds declarative configuration files
- `plugins/` holds your project plugins (created by `make:plugin`)
- Path aliases simplify imports across the project

## Directory Organization

### node_modules/fluxstack/ - Framework Code (READ-ONLY)

`@core/server` is `node_modules/fluxstack/server`: `paths` in `tsconfig.json` says so. In the framework repository, the same
files are in `core/`.

```
fluxstack/
├── framework/      # Core framework server and lifecycle
├── plugins/        # Plugin types and built-in plugins (rsc, vite, swagger, ...)
├── server/         # Server utilities (live components, jobs, monitoring, migrations)
├── client/         # Client-side framework utilities
├── config/         # defineConfig, validation
├── build/          # Build system and bundling
├── cli/            # CLI commands and generators
├── utils/          # Framework utilities
└── types/          # Framework type definitions
```

**Why read-only?**

- The next `bun install` undoes the change, and whoever clones the project does not get it
- Customization should happen through plugins or app code

**What to do instead:**

- Create plugins in `plugins/` for framework extensions
- Override behavior using plugin hooks
- Implement custom logic in `app/`
- As a last resort, `bun patch fluxstack`: the change stays in `patches/` and is applied at every install, only to the version it was made for

### app/ - Application Code (MODIFY HERE)

**Rule:** All your application code goes here

```
app/
├── server/         # Backend code
│   ├── routes/     # API route definitions (Eden Treaty)
│   ├── controllers/# Business logic and services
│   ├── live/       # Live component implementations (+ live/rooms/)
│   ├── auth/       # Auth system (guards, providers, sessions)
│   ├── cache/      # Page and data cache (cached, revalidateTag) and its drivers
│   ├── jobs/       # Background jobs, exported in index.ts
│   ├── db/         # SQLite (only with --db sqlite)
│   ├── action.ts   # Helpers for Server Actions
│   ├── page.ts     # Helpers for pages with `cache = false`
│   ├── background.ts # after() and defineJob()
│   ├── app.ts      # Elysia app configuration
│   └── index.ts    # Server entrypoint
├── client/         # Frontend code
│   ├── src/        # React application source
│   │   ├── components/  # React components
│   │   ├── pages/       # File-based routes (RSC): index.tsx -> /, blog/[slug].tsx -> /blog/:slug
│   │   ├── live/        # Client components of Live Components
│   │   ├── hooks/       # Custom React hooks
│   │   ├── lib/         # Eden Treaty client (eden-api.ts), plugin hooks
│   │   ├── framework/   # LivePage and LiveShell (yours), and the files that point to @core/client/framework/
│   │   ├── messages/    # Texts, only in sites with several languages
│   │   ├── assets/      # Images and files imported by components
│   │   ├── App.tsx      # SPA root (only with RSC_ENABLED=false)
│   │   └── main.tsx     # SPA entrypoint (only with RSC_ENABLED=false)
│   ├── public/     # Files served from the site root (/favicon.svg)
│   └── index.html  # HTML template (SPA mode)
└── shared/         # Shared code between client and server
    └── types/      # Shared TypeScript types (index.ts)
```

**Organization principles:**

- **server/routes/**: Define API endpoints with schemas
- **server/controllers/**: Implement business logic (keep routes thin)
- **client/src/**: All React code and frontend logic
- **shared/types/**: Types used by both frontend and backend

### config/ - Configuration Files

```
config/
├── system/
│   ├── swagger.config.ts  # Yours: texts of the API docs (introduction, groups)
│   ├── app.config.ts      # They point to @core/config/system/, in the package, so that
│   ├── server.config.ts   # `@config/system/server.config` keeps working
│   └── ...
├── *.config.ts          # Re-exports of system/ (@config/server.config); your own configs go here
└── index.ts             # Config aggregator: the framework's configs plus yours

@core/config/system/     # The framework's configs themselves: variables, defaults, validation
```

**Best practices:**

- Change a value in `.env`. The defaults live in `@core/config/system/`, which comes with the framework
- A field of your own goes in `config/<name>.config.ts`, exported from `config/index.ts`
- Use `defineConfig` for type safety and validation
- Keep sensitive values in environment variables

### plugins/ - External Plugins

```
plugins/
└── your-plugin/
    ├── index.ts         # Plugin entrypoint
    ├── server/          # Server-side plugin code
    ├── client/          # Client-side plugin code
    └── package.json     # Plugin metadata
```

**When to create a plugin:**

- Reusable functionality across projects
- Framework extensions (new hooks, middleware)
- Third-party integrations
- Shareable with community

**When NOT to use plugins:**

- Application-specific business logic → use `app/`
- Simple utilities → use a folder of yours in `app/server/` or `app/client/src/lib/`

## File Naming Conventions

### General Rules

- **kebab-case** for directories: `user-management/`, `auth-service/`
- **lowercase** for pages: `pages/minha-pagina.tsx` is a route; `pages/MinhaPagina.tsx` is not
- **`name.role.ts`** for routes, controllers and configs: `users.routes.ts`, `users.controller.ts`
- **PascalCase** for React components and classes: `LiveErrorBoundary.tsx`, `LiveCounter.ts`
- **camelCase** for hooks and utilities: `useTabName.ts`, `colorHarmony.ts`

### Specific Patterns

**Routes:**

```
app/server/routes/
├── users.routes.ts    # /api/users endpoints
├── auth.routes.ts     # /api/auth endpoints
├── room.routes.ts     # /api/rooms endpoints
└── index.ts           # apiRoutes: registers every *.routes.ts with .use()
```

**Controllers:**

```
app/server/controllers/
└── users.controller.ts
```

**React Components:**

```
app/client/src/components/
├── AppLayout.tsx
├── ErrorBoundary.tsx
└── ThemePicker.tsx
```

**Types:**

```
app/shared/types/
└── index.ts           # import type { User } from '@shared/types'
```

## Import Path Aliases

**Configured in `tsconfig.json`:**

```typescript
{
  "paths": {
    "@/*": ["./*"],                    // Project root
    "@/core/*": ["./node_modules/fluxstack/*"], // Framework code, with the two names
    "@core/*": ["./node_modules/fluxstack/*"],
    "@app/*": ["./app/*"],             // Application root
    "@server/*": ["./app/server/*"],   // Server code
    "@client/*": ["./app/client/*"],   // Client code
    "@shared/*": ["./app/shared/*"],   // Shared code
    "@config": ["./config/index.ts"],  // Config aggregator
    "@config/*": ["./config/*"],       // Individual configs
    "@plugins/*": ["./plugins/*"]      // Project plugins
  }
}
```

### Usage Examples

**Server-side imports:**

```typescript
// ✅ Good - Use aliases
import { UsersController } from '@server/controllers/users.controller'
import type { User } from '@shared/types'
import { serverConfig } from '@config'

// ❌ Bad - Relative paths
import { UsersController } from '../../server/controllers/users.controller'
import type { User } from '../../../shared/types'
```

**Client-side imports:**

```typescript
// ✅ Good - Use aliases
import { ThemePicker } from '@client/src/components/ThemePicker'
import { useSessionUser } from '@client/src/hooks/useSessionUser'
import type { User } from '@shared/types'

// ❌ Bad - Relative paths
import { ThemePicker } from '../../components/ThemePicker'
import { useSessionUser } from '../../hooks/useSessionUser'
```

**Plugin imports:**

```typescript
// ✅ Good - Import from core for plugin development
import type { Plugin } from '@core/plugins/types'
import { logger } from '@core/utils/logger'

// ✅ Good - Import app code if needed
import type { User } from '@shared/types'
```

### In a Monorepo

The project can be one of the `workspaces` of a larger repository. Bun may then install the framework only in the `node_modules`
of the root, and `paths` does not look in the folders above, as an import does. Created (or upgraded) inside the monorepo, the
project already has the two addresses in `tsconfig.json`. For a project you moved there, write them in both lines:

```json
"@/core/*": ["./node_modules/fluxstack/*", "../../node_modules/fluxstack/*"],
"@core/*": ["./node_modules/fluxstack/*", "../../node_modules/fluxstack/*"]
```

If the file has a `"typeRoots"` line, delete it. To publish, use the image of `dist/`: the `Dockerfile` in the root of the project
does not see the other packages of the monorepo.

### Alias Rules

1. **Always use aliases** for cross-directory imports in `app/`, `config/` and `plugins/`. In `core/`, in the framework repository, it is the opposite: relative paths only, because the package lives outside your project
2. **Relative paths OK** for same-directory imports: `./utils`, `./types`
3. **From the framework, import only the public entry points**: `@/core/client`, `@core/server`, `@core/server/live`, `@core/types/types`, `@core/plugins/types`, `@core/config/define`, `@core/utils/*`
4. **Use `@shared/*`** for code used by both client and server

## Common Patterns

### Starting from an Empty App

```bash
bunx create-fluxstack my-app --empty   # also with --db sqlite or --mode spa
```

What stays: the home page (`pages/index.tsx`), the frame (`pages/_layout.tsx` and `components/SiteHeader.tsx`), the login
(`app/server/auth/` and `/api/auth/*`; the `/entrar` and `/conta` screens are a demo and are left out), `/api/health`, `/api/ready` and the
monitoring routes. `upgrade` remembers the choice (`"fluxstack": { "empty": true }` in `package.json`) and does not bring the
demos back.

In a project that already has the demos, delete:

- in `app/client/src/pages/`: `auth.tsx`, `counter.tsx`, `form.tsx`, `ping-pong.tsx`, `room-chat.tsx`, `shared-counter.tsx`, `sobre.tsx` and `blog/`, with its test, `tests/blog.test.ts`
- the files in `app/client/src/live/` and `app/server/live/`, and `app/shared/chat-rooms.ts`
- only if you will not use the SPA mode: `App.tsx`, `main.tsx`, `pages/HomePage.tsx`, `pages/ApiTestPage.tsx`, `components/AppLayout.tsx` and `components/DemoPage.tsx`

Start `bun run dev` once before `bun run build`: it rewrites the list of Live Components, and the type check of the build reads that
list. Then write your home page in `pages/index.tsx`. The frame of every page is `pages/_layout.tsx`, with the top bar in `components/SiteHeader.tsx`, and `pages/entrar/` and `pages/conta/` are the login and the account.

### Creating a New Feature

1. **Define types** used by both sides in `app/shared/types/` (API responses need none: Eden infers them)
2. **Create route** in `app/server/routes/feature.routes.ts` and register it in `app/server/routes/index.ts`
3. **Implement controller** in `app/server/controllers/feature.controller.ts`
4. **Build UI** in `app/client/src/pages/feature.tsx` (route `/feature`; lowercase name)
5. **Use Eden Treaty** in client to call API with type safety

### Adding Configuration

1. **Create config file** in `config/feature.config.ts`
2. **Use `defineConfig`** for schema and validation
3. **Export from** `config/index.ts`
4. **Import with** `@config` alias

### Creating a Plugin

1. **Create directory** in `plugins/my-plugin/`
2. **Implement the `Plugin` type** from `@core/plugins/types`
3. **Import it and register with `.use()`** in `app/server/index.ts` (there is no auto-discovery)
4. **NPM plugins only:** also add the package to `PLUGINS_ALLOWED` (whitelist)

## Related

- [Type Safety Patterns](./type-safety.md)
- [Anti-Patterns](./anti-patterns.md)
- [Plugin Development](../resources/plugins-external.md)
- [Configuration System](../config/declarative-system.md)
