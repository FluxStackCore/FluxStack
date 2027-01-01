# CLI Commands Reference

**Version:** 1.26.0 | **Updated:** 2026-04-14

## Quick Facts

- CLI entry: `bun run cli <command>` or directly via npm scripts. They call `flux`, the executable of the `fluxstack` package
- Commands are modular, each in `@core/cli/commands/`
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
bun run dev --frontend-only    # Vite only (port 5173), for SPA projects: with RSC it answers 404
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
bun run build --skip-type-check # Full build, even with type errors
```

| Option            | Type    | Default | Description         |
| ----------------- | ------- | ------- | ------------------- |
| `--frontend-only` | boolean | false   | Build only frontend |
| `--backend-only`  | boolean | false   | Build only backend  |
| `--skip-type-check` | boolean | false | Do not check the types (same as `BUILD_TYPE_CHECK=false`) |

**Output:**

- Pages (RSC): `app/client/dist/`, copied to `dist/app/client/dist/` in the full build
- Frontend in SPA mode: `dist/client/`
- Backend: `dist/server.js`, loaded by `dist/index.js`
- Docker files, `package.json` and `.env` in `dist/` (full build only)

### start

Run the build in production mode. The port comes from `PORT`.

```bash
bun run start
```

It is the server process itself: only the build is loaded, and it stops on SIGTERM like `bun dist/index.js`.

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
| `component`  | Plain React component  | `app/client/src/components/` |
| `service`    | Reusable service       | `app/server/services/`       |
| `plugin`     | FluxStack plugin       | `plugins/`                   |

| Option       | Short | Type    | Description              |
| ------------ | ----- | ------- | ------------------------ |
| `--template` | `-t`  | string  | Template variant         |
| `--force`    | `-f`  | boolean | Overwrite existing       |
| `--dry-run`  |       | boolean | Preview without creating |

Templates: `controller` (`crud`, `minimal`), `route` (`crud`, `minimal`), `component` (`basic`, `functional`, `page`,
`form`, `full`), `service` (`crud`, `minimal`, `repository`), `plugin` (`basic`, `full`, `server`, `client`).

- `controller crud` expects the service: generate both with the same name. It also writes `app/server/schemas/`, and `service` writes `app/server/repositories/`.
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

Delete the imports and the `.use()` first: while a file in `app/`, `config/` or `plugins/` still imports the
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

Manage the npm dependencies of plugins in `plugins/` that have their own `package.json`. `list` says how many plugins it found.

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

Create new FluxStack project. The generator is the `create-fluxstack` package: the CLI of a project only says so.

```bash
bunx create-fluxstack my-app
bunx create-fluxstack my-app --no-git
bunx create-fluxstack my-app --no-install
bunx create-fluxstack my-app --db sqlite  # Accounts and sessions kept in SQLite (default: in memory)
bunx create-fluxstack my-app --empty      # Without the demos; combines with the other options
bunx create-fluxstack my-app --mode spa   # React SPA; the default is ssr (RSC pages)
```

### make:admin

Give the `admin` role to an account of the project's database (`--db sqlite` or `postgres`). If the account does not exist, asks its
name and password and creates it, even with `AUTH_REGISTRATION=closed`. If its e-mail was never confirmed, asks for a new password:
anyone could have created it. Otherwise shows whose it is and asks to confirm; `--yes` skips that. See [Contas](../resources/account-emails.md#o-primeiro-administrador).

```bash
bun run cli make:admin ana@example.com
bun run cli make:admin ana@example.com --yes   # For scripts; the e-mail must be confirmed
```

### upgrade

Update an existing project to a newer FluxStack. A fix (1.27.1) does not need it: `bun update fluxstack` is enough, and no file of
the project changes. `upgrade` is for a new version (1.28), which may also change the template (`app/`, `config/`, `vite.config.ts`).

```bash
bun run cli upgrade --dry-run             # What would change; writes nothing
bun run cli upgrade                       # Latest version, in the branch fluxstack-upgrade-<version>
bun run cli upgrade 1.26.0                # A given version
bunx create-fluxstack@latest upgrade      # Same, for projects older than 1.25 (from 1.20 on)
```

| Option        | Short | Description                                                             |
| ------------- | ----- | ----------------------------------------------------------------------- |
| `--dry-run`   |       | Only show the plan                                                      |
| `--continue`  |       | Go on after solving conflicts, a failed check or an interruption        |
| `--from`      |       | Version the project came from, if the detected one is wrong             |
| `--no-checks` |       | Skip install, types, tests and build at the end                         |
| `--yes`       | `-y`  | Do not ask before applying (without a terminal it never asks)           |

How it works (`core/templates/upgrade-project.ts`, in the framework repository):

1. Requires a clean Git tree. A project without Git gets one, with a commit of how it was
2. Creates the old version again from npm (the merge base) and the new one, with the same name, render mode and database
3. Rehearses the merge in a temporary repository and prints the plan. `--dry-run` stops here
4. Applies it as one commit in a new branch, then runs `bun install`, `tsc`, the `test` script and the build

`package.json` is merged key by key: your additions stay, and when both sides changed a dependency the newer range wins and is
reported. `bun.lock` is always yours, completed by `bun install`. Outside `config/`, a file you deleted stays deleted and a file
you changed stays even if the new version dropped it. A whole line of yours (an import, a `.use(...)`, a list item) next to one
that the new version changed or removed is joined. Everything else that both sides changed is a normal Git conflict: solve it,
`git add`, and run the `bunx ... --continue` it prints (`bun run cli` may not start before that).

**Coming from 1.26 or older, `core/` leaves the project.** The framework comes from the `fluxstack` package, `@core/...` keeps
working in your code, and no file you wrote in `app/` is touched.

- A file of `core/` you changed is a conflict. The upgrade prints the command that shows what you had changed and the `git rm`
  that deletes the files. To keep the change, use a plugin, a `.env` option, `pages/_layout.tsx` or `pages/_error.tsx`; as a last
  resort, `bun patch fluxstack`, which keeps it in `patches/` and applies it at each install, only to the version it was made for.
- A file you created in `core/` stays there and is listed at the end: move it to `app/` or `plugins/`.
- What Git did not track in `core/` (generated lists, a `.log`) leaves too. The commands to give up bring it back.
- A file of `config/system/` in which you changed a default or added a field is a conflict: the fields moved to
  `@core/config/system/`. Keep the new file, put the value in `.env` and a field of your own in `config/<name>.config.ts`; it warns
  at the end if you kept the old file. It also warns when your `config/index.ts` exports one of the framework's parts
  (`pluginsConfig`, for example) from a file of yours: the framework no longer reads `@config`, so that value has to go to `.env`.
- Going to 1.28, where the Live became one package, it changes the imports in your code (`@fluxstack/live-react` → `@fluxstack/live/react`) in a commit of its own, and the old packages leave `package.json`. Names built from parts, or written outside `.ts`, `.tsx`, `.js` and `.vue` files, are yours to change.

**After that, a fix is `bun update fluxstack`.** `upgrade` starts from the version in `"fluxstack": { "template" }` of `package.json`
(without it, from the installed package), and when the template is the same in both versions it says so and does nothing.
If you changed the framework with `bun patch`, `bun update fluxstack` stays at the patched version and a new version drops the change:
the upgrade lists the patch at the end with the commands to [redo it](../patterns/anti-patterns.md#never-modify-the-framework-in-node_modules).

**To give up**, run the commands it prints, in order: they go back to your branch, delete the upgrade branch, bring `core/` back
with what Git did not track there, and run `bun install`. They work with the conflicts half solved too.

At the end it lists what no check catches, with file and line (`core/templates/upgrade-pending.ts`, in the framework repository):
Live Components without `static updatableFields`; scripts in `package.json` that call `make:component` (removed in 1.27) or a file
of `core/`; lines that name a file of `core/` by its path, in code, CI or a Dockerfile; files left in `core/`; a `.use(...)` of yours
that is gone; and calls to `clientHooks.register` in `plugins/`, `app/` and `config/` (it sends nothing since 1.27). `--dry-run`
shows the same list, except what depends on how you solve the conflicts.

Exit code 1 means conflicts to solve or a failed check; the output says which, and how to give up.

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
# Alias: create:live. make:component was removed in 1.27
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
bun run dev:frontend     # Frontend only (Vite, port 5173; SPA projects)
bun run dev:backend      # Backend only (Elysia)

# Build
bun run build            # Full production build (frontend + backend)
bun run build:frontend   # Frontend build only
bun run build:backend    # Backend build only

# Production
bun run start            # Runs the build; without one, says to run bun run build

# Testing
bun test                 # tests/, on Bun (`--watch`, `--coverage`)

# Only in the FluxStack repository
bunx vitest run          # Unit and integration tests
bun run test:e2e         # Playwright end-to-end tests
bun run test:e2e:ui      # Playwright with interactive UI
bun run test:e2e:headed  # Playwright in headed browser mode
bun run test:e2e:transport  # Only the Live transports
bun run test:e2e:install    # Install the Playwright browser
bun run typecheck:api       # Type-check API routes (tsconfig.api-strict.json)

# Code Quality
bunx tsc --noEmit        # Types
bun run lint             # Biome
bun run format           # Biome, writes the formatting
bun run check:any        # Fails if a new `any` appears (framework repository)
bun run check:strict     # Stricter types in core/ and tests/unit (framework repository)
bun run check:upgrade    # Creates a project with the version on npm and upgrades it to this code (framework repository)
bun run check:project    # Packs this code, creates a project and uses it, dev to production (framework repository)
bun run check:speed      # Pages and build against the last npm release, side by side (framework repository)

# Generators & Utilities
bun run make:live        # Create a Live Component
bun run sync-version     # Writes version.ts from package.json (framework repository)
bun run cli              # Direct access to FluxStack CLI
bun run create           # Create new FluxStack project (framework repository)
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
