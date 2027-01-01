# Anti-Patterns

**Version:** 1.26.0 | **Updated:** 2026-12-27

## Quick Facts

- FluxStack has strict rules to maintain type safety and stability
- Violations break type inference, cause runtime errors, or introduce security issues
- Most issues stem from ignoring the separation between the framework (`@core/*`) and `app/`

## Framework Violations

### Never Modify the Framework in `node_modules`

```typescript
// ❌ NEVER do this
// Editing node_modules/fluxstack/server/index.ts

// ✅ Use extension points instead
// Create plugins in plugins/
// Change settings in .env and config/
// Change the look and the error screens in pages/_layout.tsx and pages/_error.tsx
// Add business logic in app/
```

**Why**: the framework is the `fluxstack` package. The next `bun install` undoes the change, and nobody who clones the project gets it.

**Last resort**: `bun patch fluxstack`, edit the files, `bun patch --commit node_modules/fluxstack`. The change goes to `patches/`, in Git, and
`bun install` applies it again, also in the Docker image. Stop `bun run dev` first: `bun patch` replaces the folder, which stops it with
`Module not found`, and it does not watch `node_modules`. Start it again to see each change.

The patch is valid only for the version it was made for. While it exists, `bun update fluxstack` stays at that version, without the
fixes of the next ones; and when `upgrade` takes the project to another version, Bun leaves the change out without a warning (the
`upgrade` tells you). To redo it, delete the `fluxstack@<version>` line of `patchedDependencies` in `package.json` and run:

```bash
bun update fluxstack        # not needed after an upgrade
bun patch fluxstack
git apply --directory=node_modules/fluxstack patches/fluxstack@1.27.0.patch   # if it refuses, redo the change by hand
bun patch --commit node_modules/fluxstack
git rm patches/fluxstack@1.27.0.patch
```

If the project is a folder of a larger repository, `--directory` takes the path from the repository root
(`apps/shop/node_modules/fluxstack`): without it, `git apply` changes nothing and does not say so.

## Eden Treaty Anti-Patterns

### Never Wrap Eden Treaty

```typescript
// ❌ WRONG - Wrapping breaks type inference
async function apiCall<T>(fn: () => Promise<any>): Promise<T> {
  try {
    const result = await fn()
    return result.data as T // Type cast = lost inference
  } catch (error) {
    throw error
  }
}

const user = await apiCall<User>(() => api.users({ id: 1 }).get())
// user type is manually cast, not inferred

// ✅ CORRECT - Use Eden Treaty directly
const { data, error } = await api.users({ id: 1 }).get()
// data is automatically typed as UserResponse
```

**Why**: Eden Treaty's power is automatic type inference. Wrappers destroy this.

### Never Omit Response Schemas

```typescript
// ❌ WRONG - No response schema
export const usersRoutes = new Elysia({ prefix: '/users' }).get('/', () => {
  return { users: [] } // Not validated, not documented; Eden infers never[]
})

// ✅ CORRECT - Always define response schema
export const usersRoutes = new Elysia({ prefix: '/users' }).get(
  '/',
  () => {
    return { users: [] }
  },
  {
    detail: { summary: 'List users', description: 'All users.' },
    response: t.Object({
      users: t.Array(
        t.Object({
          id: t.Number(),
          name: t.String(),
        }),
      ),
    }),
  },
)
```

**Why**: Response schemas check what leaves the server, type each error status AND generate Swagger docs.

### Never Define Types Manually for API Responses

```typescript
// ❌ WRONG - Manual type definitions
interface UserResponse {
  id: number
  name: string
}
const { data } = await api.users.get()
const users = data as UserResponse[] // Type assertion

// ✅ CORRECT - Let Eden Treaty infer types
const { data, error } = await api.users.get()
// TypeScript automatically knows data.users is User[]
```

## Configuration Anti-Patterns

### Never Use process.env Directly

```typescript
// ❌ WRONG - No validation, no type safety
const port = process.env.PORT || 3000
const debug = process.env.DEBUG === 'true'

// ✅ CORRECT - Use config system
import { serverConfig, loggerConfig } from '@config'
const port = serverConfig.server.port // number, validated
const debug = loggerConfig.level === 'debug' // validated
```

### Never Hardcode Configuration

```typescript
// ❌ WRONG - Hardcoded values
const corsOrigins = ['http://localhost:5173', 'https://myapp.com']

// ✅ CORRECT - Use environment-based config
import { serverConfig } from '@config/server.config'
const corsOrigins = serverConfig.cors.origins
```

## Import Path Anti-Patterns

### Never Use Deep Relative Imports

```typescript
// ❌ WRONG - Brittle, hard to refactor
import { api } from '../../../lib/eden-api'
import type { User } from '../../../../shared/types'

// ✅ CORRECT - Use path aliases
import { api } from '@client/src/lib/eden-api'
import type { User } from '@shared/types'
```

This is for your code (`app/`, `config/`, `plugins/`). In the framework repository, the files of `core/` import each other by relative path.

### Never Import Server Code in a Client Component

```typescript
'use client'
// ❌ WRONG: the module would go to the browser. The build refuses it
import { getPosts } from '@server/posts'

// ✅ CORRECT: types only; the data comes as a prop, from the API or from a Server Action
import type { Post } from '@server/posts'
```

### Never Import Core Internals

```typescript
// ❌ WRONG - Internal implementation details
import { serveAction } from '@core/plugins/built-in/rsc/action-gate'

// ✅ CORRECT - Use public exports only
import { ValidationError } from '@core/utils/errors'
```

## Plugin Security Anti-Patterns

### Never Turn Off the NPM Whitelist

```bash
# ❌ WRONG - Any npm plugin passed to .use() is accepted
PLUGINS_ENFORCE_NPM_WHITELIST=false

# ✅ CORRECT - Whitelist the packages you registered
PLUGINS_ALLOWED=fluxstack-plugin-auth,@acme/fplugin-payments
```

Plugins only run when registered with `.use()` in `app/server/index.ts`; nothing is loaded by itself.

### Never Skip Plugin Auditing

```bash
# ❌ WRONG - Installing without audit
bun add some-random-plugin

# ✅ CORRECT - Use plugin:add with audit
bun run cli plugin:add some-random-plugin
# Automatically audits before install
```

### Never Trust Plugin Config Blindly

```typescript
// ❌ WRONG - Using unvalidated values
database.connect(process.env.DB_URL as string)

// ✅ CORRECT - Validate with schema: the boot stops with a clear message
const dbConfig = defineConfig({
  connectionString: config.string('DB_URL', '', true),
})
database.connect(dbConfig.connectionString)
```

## Route Definition Anti-Patterns

### Never Mix Business Logic in Routes

```typescript
// ❌ WRONG - Database logic in route
export const usersRoutes = new Elysia({ prefix: '/users' }).get('/', async () => {
  const db = await connectDB()
  const users = await db.query('SELECT * FROM users')
  await db.close()
  return { users }
})

// ✅ CORRECT - Use controller/service pattern
export const usersRoutes = new Elysia({ prefix: '/users' }).get('/', async () => {
  return await UsersController.getUsers()
})
```

### Never Forget Error Handling

```typescript
// ❌ WRONG - Unhandled errors
.post('/', async ({ body }) => {
  const user = await createUser(body)  // May throw
  return { user }
})

// ✅ CORRECT - Handle errors properly
.post('/', async ({ body, status }) => {
  try {
    const user = await createUser(body)
    return { success: true, user }
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    return status(400, { success: false, error: message })
  }
})
```

## Testing Anti-Patterns

### Never Test Against Real API

```typescript
// ❌ WRONG - Real API calls in tests
it('should fetch users', async () => {
  const { data } = await api.users.get() // Hits real backend
  expect(data.users).toBeDefined()
})

// ✅ CORRECT - Mock Eden Treaty
vi.mock('@client/src/lib/eden-api', () => ({
  api: {
    users: {
      get: vi.fn().mockResolvedValue({
        data: { users: [{ id: 1, name: 'Test' }] },
        error: null,
      }),
    },
  },
}))
```

## Build Anti-Patterns

### Never Import Dev Dependencies in Production

```typescript
// ❌ WRONG - Conditional import that still bundles
import { DevTools } from 'react-devtools' // Always bundled

if (process.env.NODE_ENV === 'development') {
  DevTools.init()
}

// ✅ CORRECT - Dynamic import for dev-only
if (import.meta.env.DEV) {
  const { DevTools } = await import('react-devtools')
  DevTools.init()
}
```

## Live Component Security Anti-Patterns

### Never Omit publicActions

```typescript
// ❌ WRONG - No publicActions = ALL remote actions blocked (secure by default)
export class MyComponent extends LiveComponent<State> {
  static componentName = 'MyComponent'
  static updatableFields = [] as const
  static defaultState = { count: 0 }

  async increment() {
    this.state.count++
  } // Client CANNOT call this!
}

// ✅ CORRECT - Explicitly whitelist callable methods
export class MyComponent extends LiveComponent<State> {
  static componentName = 'MyComponent'
  static publicActions = ['increment'] as const // Only increment is callable
  static updatableFields = [] as const
  static defaultState = { count: 0 }

  async increment() {
    this.state.count++
  }

  // Internal helper - not in publicActions, so not callable from client
  private _recalculate() {
    /* ... */
  }
}
```

**Why**: Components without `publicActions` deny ALL remote actions. This is secure by default - if you forget, nothing is exposed rather than everything.

### Never Open More Fields Than the Screen Writes

```typescript
// ❌ DANGEROUS - anyone can write `isAdmin` from the browser console
static defaultState = { draft: '', isAdmin: false }
static updatableFields = '*'

// ✅ CORRECT - only what the screen binds with $field or $set
static updatableFields = ['draft'] as const
```

**Why**: `static updatableFields` is what the browser may write, and without the list it writes nothing. The list is enough: `setValue` does not go in `publicActions`. Never use `static updatableFields = '*'` (every key of `defaultState`) in a component whose state has anything the client must not change.

### Never Trust MIME Types Alone for Uploads

```typescript
// ❌ WRONG - Only checking MIME type header (easily spoofed)
if (file.type === 'image/jpeg') {
  // Accept file - but it could be an EXE with a fake MIME header!
}

// ✅ CORRECT - Framework validates magic bytes automatically
// FileUploadManager.validateContentMagicBytes() runs on completeUpload()
// No manual code needed - the framework handles this
```

**Why**: MIME types come from the client and can be spoofed. The framework validates actual file content (magic bytes) against the claimed type.

### Never Store Sensitive Data in State

```typescript
// ❌ WRONG - Token goes to the client via STATE_UPDATE/STATE_DELTA
export class Chat extends LiveComponent<State> {
  static updatableFields = [] as const
  static defaultState = { messages: [], token: '' } // token synced to client!
  static publicActions = ['connect'] as const

  async connect(payload: { token: string }) {
    this.state.token = payload.token // 💀 Visible in browser DevTools!
  }
}

// ✅ CORRECT - Use $private for server-only data
export class Chat extends LiveComponent<State> {
  static updatableFields = [] as const
  static defaultState = { messages: [] as string[] }
  static publicActions = ['connect'] as const

  async connect(payload: { token: string }) {
    this.$private.token = payload.token // 🔒 Never leaves the server
    this.state.messages = await fetchMessages(payload.token)
  }
}
```

**Why**: Everything in `state` is serialized and sent to the client. Use `$private` for tokens, API keys, internal IDs, or any data the client should not see.

### Never Ignore Double Extensions

```typescript
// ❌ WRONG - Only checking last extension
const ext = filename.split('.').pop() // Returns 'jpg' for 'malware.exe.jpg'

// ✅ CORRECT - Framework checks all intermediate extensions automatically
// FileUploadManager blocks files like 'malware.exe.jpg'
// No manual code needed - handled at framework level
```

## Summary Table

| Anti-Pattern                    | Impact                | Solution                        |
| ------------------------------- | --------------------- | ------------------------------- |
| Modifying `node_modules`        | Undone by the install | Use plugins/app                 |
| Wrapping Eden Treaty            | Lost type inference   | Use directly                    |
| Missing response schemas        | Unchecked responses   | Always define schemas           |
| Direct process.env              | No validation         | Use config system               |
| Deep relative imports           | Fragile paths         | Use aliases                     |
| NPM plugins without whitelist   | Security risk         | Set PLUGINS_ALLOWED             |
| Business logic in routes        | Unmaintainable        | Use controllers                 |
| Missing `publicActions`         | All actions blocked   | Always define whitelist         |
| Opening every field with `'*'`  | Privilege escalation  | List the fields the screen writes |
| Sensitive data in `state`       | Data leak to client   | Use `$private` instead          |
| Trusting MIME types alone       | File disguise attacks | Framework validates magic bytes |

## Related

- [Project Structure](./project-structure.md)
- [Type Safety](./type-safety.md)
- [Plugin Security](../core/plugin-system.md)
- [Routes with Eden Treaty](../resources/routes-eden.md)
- [Live Components](../resources/live-components.md)
- [Live Upload](../resources/live-upload.md)
