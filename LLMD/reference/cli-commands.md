# CLI Commands Reference

**Version:** 1.24.0 | **Updated:** 2026-04-14

## Quick Facts

- CLI entry: `bun run cli <command>` or directly via npm scripts
- Commands are modular, each in `core/cli/commands/`
- Commands exported by plugins in `plugins/` (`commands: [...]`) appear in the CLI as `<plugin>:<command>`
- Options accept `--name value` and `--name=value`; `--flag=false` turns a flag off
- An unknown command or option, an invalid value or a failure exits with code 1
- `--help` after any command shows its options
- Names start with a letter and have only letters, numbers, `-` and `_`: no folders
- Aliases supported (e.g., `g` for `generate`)

## Development Commands

### dev

Start full-stack development server with hot reload.

```bash
bun run dev                    # Full-stack: everything at http://localhost:3000
bun run dev --port 4000        # Custom port (or PORT=4000)
bun run dev --frontend-only    # Vite only (port 5173)
bun run dev --backend-only     # Elysia only (port 3000)
bun run dev --frontend-port 8080  # Custom Vite port (or VITE_PORT=8080)
```

| Option            | Short | Type    | Default     | Description              |
| ----------------- | ----- | ------- | ----------- | ------------------------ |
| `--frontend-only` | `-f`  | boolean | false       | Run only Vite dev server |
| `--backend-only`  | `-b`  | boolean | false       | Run only Elysia server   |
| `--port`          | `-p`  | number  | `PORT`      | Backend port             |
| `--frontend-port` |       | number  | `VITE_PORT` | Vite port                |

## Build Commands

### build

Build application for production.

```bash
bun run build                  # Full build (frontend + backend)
bun run build --frontend-only  # Vite build only
bun run build --backend-only   # Server bundle only
```

| Option            | Type    | Default | Description         |
| ----------------- | ------- | ------- | ------------------- |
| `--frontend-only` | boolean | false   | Build only frontend |
| `--backend-only`  | boolean | false   | Build only backend  |

**Output:**

- Pages (RSC): `app/client/dist/`, copied to `dist/app/client/dist/` in the full build
- Frontend in SPA mode: `dist/client/`
- Backend: `dist/index.js`
- Docker files, `package.json` and `.env` in `dist/` (full build only)

## Generator Commands

### generate

Generate code from templates.

```bash
bun run cli generate <type> <name> [options]
# Aliases: g, gen

bun run cli g controller user
bun run cli g component UserCard
bun run cli g service auth
bun run cli g route post
bun run cli g plugin my-plugin
```

| Type         | Description            | Output Location              |
| ------------ | ---------------------- | ---------------------------- |
| `controller` | Business logic handler | `app/server/controllers/`    |
| `route`      | API endpoint           | `app/server/routes/`         |
| `component`  | React component        | `app/client/src/components/` |
| `service`    | Reusable service       | `app/server/services/`       |
| `plugin`     | FluxStack plugin       | `plugins/`                   |

| Option       | Short | Type    | Description              |
| ------------ | ----- | ------- | ------------------------ |
| `--template` | `-t`  | string  | Template variant         |
| `--force`    | `-f`  | boolean | Overwrite existing       |
| `--dry-run`  |       | boolean | Preview without creating |

Templates: `controller` (`crud`, `minimal`), `route` (`crud`, `minimal`), `component` (`basic`, `functional`, `page`,
`form`, `full`), `service` (`crud`, `minimal`, `repository`), `plugin` (`basic`, `full`, `server`, `client`).

- `controller crud` expects the service: generate both with the same name.
- `route` creates only `post.routes.ts`, with in-memory data to replace. Register it with `.use(postRoutes)` in
  `app/server/routes/index.ts` (it answers at `/api/posts`) and describe the group in `config/system/swagger.config.ts`.
- `component AboutUs --template page` creates `app/client/src/pages/about-us.tsx`, which is already the page `/about-us`.

### generate:interactive (wizard)

Interactive generator with prompts.

```bash
bun run cli generate:interactive
# Aliases: gi, gen:i
# Walks through generation options step by step
```

## Plugin Management Commands

### plugin:add

Install and whitelist an NPM plugin securely.

```bash
bun run cli plugin:add <plugin-name> [options]

bun run cli plugin:add fluxstack-plugin-auth
bun run cli plugin:add @acme/fplugin-payments --skip-audit
```

| Option                | Description              |
| --------------------- | ------------------------ |
| `--skip-audit`        | Skip npm security audit  |
| `--skip-confirmation` | Skip confirmation prompt |

**Actions performed:**

1. Validates plugin name
2. Runs npm audit (unless skipped)
3. Installs plugin
4. Adds to `PLUGINS_ALLOWED` in `.env`

The plugin only starts working after you import it and call `.use()` in `app/server/index.ts`:

```typescript
import { cryptoAuthPlugin } from '@fluxstack/plugin-crypto-auth'

const framework = new FluxStackFramework()
  .use(cryptoAuthPlugin)
```

Accepted names: `fluxstack-plugin-*`, `fplugin-*`, `@fluxstack/plugin-*`, `@fplugin/*`, `@org/fluxstack-plugin-*` and `@org/fplugin-*`.

### plugin:remove

Remove plugin from whitelist and optionally uninstall.

```bash
bun run cli plugin:remove <plugin-name> [options]
# Alias: plugin:rm

bun run cli plugin:remove fluxstack-plugin-auth
bun run cli plugin:remove my-plugin --keep-installed
```

| Option                | Description                              |
| --------------------- | ---------------------------------------- |
| `--skip-confirmation` | Skip confirmation prompt                 |
| `--keep-installed`    | Only remove from whitelist, keep package |

Delete the imports and the `.use()` first: while a file in `app/`, `config/`, `core/` or `plugins/` still imports the
package, the command lists it and changes nothing.

### plugin:list

List plugins: installed npm packages, whitelisted ones and folders in `plugins/`.

```bash
bun run cli plugin:list [options]
# Alias: plugin:ls

bun run cli plugin:list
bun run cli plugin:list --installed
bun run cli plugin:list --whitelisted
bun run cli plugin:list --json
```

| Option          | Description                     |
| --------------- | ------------------------------- |
| `--installed`   | Show only installed NPM plugins |
| `--whitelisted` | Show only whitelisted plugins   |
| `--json`        | Output as JSON                  |

### plugin:deps

Manage the npm dependencies of plugins in `plugins/` that have their own `package.json`.

```bash
bun run cli plugin:deps <subcommand> [options]

bun run cli plugin:deps install           # Install all plugin deps
bun run cli plugin:deps install --dry-run # Preview installation
bun run cli plugin:deps list              # List plugin dependencies
bun run cli plugin:deps list --plugin my-plugin  # Specific plugin
bun run cli plugin:deps check             # Check for conflicts
```

| Subcommand | Description                 |
| ---------- | --------------------------- |
| `install`  | Install plugin dependencies |
| `list`     | Show plugin dependencies    |
| `check`    | Detect dependency conflicts |

## Project Commands

### create

Create new FluxStack project (used by create-fluxstack).

```bash
bunx create-fluxstack my-app
bunx create-fluxstack my-app --no-git
bunx create-fluxstack my-app --no-install
bunx create-fluxstack my-app --db sqlite  # Accounts and sessions kept in SQLite (default: in memory)
bunx create-fluxstack my-app --mode spa   # React SPA; the default is ssr (RSC pages)
```

### make:plugin

Create a new plugin scaffold.

```bash
bun run cli make:plugin <name>

bun run cli make:plugin my-custom-plugin
# Alias: create:plugin
```

| Option          | Short | Description                           |
| --------------- | ----- | ------------------------------------- |
| `--template`    | `-t`  | `basic`, `full`, `server` or `client` |
| `--description` | `-d`  | Plugin description                    |
| `--force`       | `-f`  | Overwrite existing files              |

**Creates:**

```
plugins/my-custom-plugin/
├── index.ts        # Plugin entry
├── config/         # Plugin config
└── README.md       # Documentation
```

Register it with `.use()` in `app/server/index.ts`.

### make:live

Create a Live Component: the server class in `app/server/live/` and a React component in `app/client/src/live/`.

```bash
bun run cli make:live Counter --type=counter
# Aliases: make:component, create:live
```

| Option        | Short | Description                                    |
| ------------- | ----- | ---------------------------------------------- |
| `--type`      | `-t`  | `basic` (default), `counter`, `form` or `chat` |
| `--room`      | `-r`  | Default room                                   |
| `--no-client` |       | Server only                                    |
| `--force`     | `-f`  | Overwrite                                      |

## Help Command

### help

Display help for commands.

```bash
bun run cli help
bun run cli help <command>

bun run cli help dev
bun run cli help generate
```

## NPM Script Shortcuts

Standard npm scripts in `package.json`:

```bash
# Development
bun run dev              # Full-stack dev (backend + frontend)
bun run dev:frontend     # Frontend only (Vite, port 5173)
bun run dev:backend      # Backend only (Elysia)

# Build
bun run build            # Full production build (frontend + backend)
bun run build:frontend   # Frontend build only
bun run build:backend    # Backend build only

# Production
bun run start            # NODE_ENV=production bun dist/index.js

# Testing
bun test                 # tests/, on Bun (`--watch`, `--coverage`)

# Only in the FluxStack repository
bunx vitest run          # Unit and integration tests
bun run test:e2e         # Playwright end-to-end tests
bun run test:e2e:ui      # Playwright with interactive UI
bun run test:e2e:headed  # Playwright in headed browser mode
bun run test:e2e:transport  # Only the Live transports
bun run test:e2e:install    # Install the Playwright browser

# Code Quality
bunx tsc --noEmit        # Types
bun run typecheck:api    # Type-check API routes (tsconfig.api-strict.json)
bun run lint             # Biome
bun run format           # Biome, writes the formatting
bun run check:any        # Fails if a new `any` appears (framework repository)
bun run check:strict     # Stricter types in core/ and tests/unit (framework repository)

# Generators & Utilities
bun run make:component   # Create a Live Component (same as make:live)
bun run sync-version     # Sync version across package.json and version.ts
bun run cli              # Direct access to FluxStack CLI
bun run create           # Create new FluxStack project
```

## Environment Variables for CLI

| Variable    | Effect                                       |
| ----------- | -------------------------------------------- |
| `LOG_LEVEL` | Set log verbosity (debug, info, warn, error) |
| `NODE_ENV`  | development/production mode                  |
| `PORT`      | Port of `dev` and `start`                    |
| `VITE_PORT` | Vite port in development                     |

## Related

- [Build System](../core/build-system.md)
- [Plugin System](../core/plugin-system.md)
- [Project Structure](../patterns/project-structure.md)
