# CLI Commands Reference

**Version:** 1.23.0 | **Updated:** 2026-04-14

## Quick Facts

- CLI entry: `bun run cli <command>` or directly via npm scripts
- Commands are modular, each in `core/cli/commands/`
- Plugins can register custom commands
- Aliases supported (e.g., `g` for `generate`)

## Development Commands

### dev

Start full-stack development server with hot reload.

```bash
bun run dev                    # Full-stack (default)
bun run dev --port 4000        # Custom backend port
bun run dev --frontend-only    # Vite only (port 5173)
bun run dev --backend-only     # Elysia only (port 3000)
bun run dev --frontend-port 8080  # Custom Vite port
```

| Option            | Short | Type    | Default | Description              |
| ----------------- | ----- | ------- | ------- | ------------------------ |
| `--port`          | `-p`  | number  | 3000    | Backend server port      |
| `--frontend-port` |       | number  | 5173    | Frontend server port     |
| `--frontend-only` | `-f`  | boolean | false   | Run only Vite dev server |
| `--backend-only`  | `-b`  | boolean | false   | Run only Elysia server   |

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
| `--production`    | boolean | true    | Enable minification |

**Output:**

- Frontend: `dist/client/`
- Backend: `dist/index.js`
- Config: `dist/config/`

## Generator Commands

### generate

Generate code from templates.

```bash
bun run cli generate <type> <name> [options]
# Aliases: g, gen

bun run cli g controller user
bun run cli g component UserCard
bun run cli g service auth
bun run cli g route api/users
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
| `--path`     | `-p`  | string  | Custom output path       |
| `--template` | `-t`  | string  | Template variant         |
| `--force`    | `-f`  | boolean | Overwrite existing       |
| `--dry-run`  |       | boolean | Preview without creating |

### interactive (wizard)

Interactive generator with prompts.

```bash
bun run cli interactive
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
4. Enables `PLUGINS_DISCOVER_NPM=true`
5. Adds to `PLUGINS_ALLOWED` whitelist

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

### plugin:list

List all plugins (installed, whitelisted, discovered).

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

Manage plugin dependencies.

```bash
bun run cli plugin:deps <subcommand> [options]

bun run cli plugin:deps install           # Install all plugin deps
bun run cli plugin:deps install --dry-run # Preview installation
bun run cli plugin:deps list              # List plugin dependencies
bun run cli plugin:deps list --plugin crypto-auth  # Specific plugin
bun run cli plugin:deps check             # Check for conflicts
bun run cli plugin:deps clean             # Remove unused deps
```

| Subcommand | Description                 |
| ---------- | --------------------------- |
| `install`  | Install plugin dependencies |
| `list`     | Show plugin dependencies    |
| `check`    | Detect dependency conflicts |
| `clean`    | Remove unused dependencies  |

## Project Commands

### create

Create new FluxStack project (used by create-fluxstack).

```bash
bunx create-fluxstack my-app
bunx create-fluxstack my-app --no-git
bunx create-fluxstack my-app --no-install
```

### make:plugin

Create a new plugin scaffold.

```bash
bun run cli make:plugin <name>

bun run cli make:plugin my-custom-plugin
```

**Creates:**

```
plugins/my-custom-plugin/
├── index.ts        # Plugin entry
├── config/         # Plugin config
└── README.md       # Documentation
```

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
bun run build:exe        # Build + compile to executable

# Production
bun run start            # NODE_ENV=production bun dist/index.js

# Testing
bun run test             # vitest (watch mode)
bun run test:ui          # vitest with browser UI (--ui)
bun run test:coverage    # vitest run with coverage report
bun run test:e2e         # Playwright end-to-end tests
bun run test:e2e:ui      # Playwright with interactive UI
bun run test:e2e:headed  # Playwright in headed browser mode

# Code Quality
bun run typecheck:api    # Type-check API routes (tsconfig.api-strict.json)

# Generators & Utilities
bun run make:component   # Scaffold a new component via CLI
bun run sync-version     # Sync version across package.json and version.ts
bun run cli              # Direct access to FluxStack CLI
bun run create           # Create new FluxStack project
```

## Environment Variables for CLI

| Variable         | Effect                                       |
| ---------------- | -------------------------------------------- |
| `LOG_LEVEL`      | Set log verbosity (debug, info, warn, error) |
| `NODE_ENV`       | development/production mode                  |
| `FLUXSTACK_MODE` | full-stack/backend-only/frontend-only        |

## Related

- [Build System](../core/build-system.md)
- [Plugin System](../core/plugin-system.md)
- [Project Structure](../patterns/project-structure.md)
