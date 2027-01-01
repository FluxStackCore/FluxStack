# Troubleshooting

**Version:** 1.26.0 | **Updated:** 2026-12-27

## Quick Facts

- Most issues: missing CSRF token, wrong imports, or port conflicts
- Always run `bunx tsc --noEmit` to check types first
- Development URLs: App + API :3000 (Vite is proxied behind Elysia), Swagger :3000/swagger

## Diagnostic Commands

```bash
# Check APIs
curl http://localhost:3000/api/health

# Check TypeScript
bunx tsc --noEmit

# Check tests
bun test

# Check build
bun run build
```

## Type Inference Issues

### Problem: `data` Is Possibly `null`

**Cause:** `data` only holds a 2xx body. When the request fails it is `null`, and the body comes in `error.value`.

**Solution:**

```typescript
const { data, error } = await api.users.get()
if (error) return console.error(error.status, error.value)
data.users // User[]
```

### Problem: Array Typed as `never[]`

**Cause:** The route returns `[]` and has no response schema.

**Solution:**

```typescript
// Add response schema to route
export const usersRoutes = new Elysia().get('/', handler, {
  response: t.Object({
    users: t.Array(
      t.Object({
        id: t.Number(),
        name: t.String(),
        email: t.String(),
      }),
    ),
  }),
})
```

### Problem: TypeScript Doesn't See Type Changes

**Solution:**

```bash
# 1. Restart TS Server (VS Code)
Ctrl+Shift+P → "TypeScript: Restart TS Server"

# 2. Or clear cache
rm -rf node_modules/.cache
bun install
```

## Server Issues

### Problem: Server Stops at Boot: `Falta a variável de ambiente X` or `X precisa ser`

**Symptom:** The log names a variable with a missing or invalid value. With `@fluxstack/config` 1.1.0 the text is in
English: `Field 'x' is required` or `must be`.

**Solution:** Set it in `.env`. See [Environment Variables](../config/environment-vars.md). `JWT_SECRET` and `APP_SESSION_SECRET` were
required in production up to 1.25; since 1.26 nothing asks for them.

### Problem: Port Already in Use

**Symptom:** `EADDRINUSE: a porta 3000 já está em uso`, or `Vite: a porta 5173 já está em uso`

**Solution:**

```bash
# Find process (Linux/Mac)
lsof -i :3000
kill -9 <PID>

# Find process (Windows)
netstat -ano | findstr :3000
taskkill /F /PID <PID>

# Or use different port
PORT=3001 bun run dev

# Two projects at the same time: Vite needs its own port too
PORT=3001 VITE_PORT=5174 bun run dev
```

### Problem: `dev:frontend` Answers 404

**Cause:** It starts only Vite, and with RSC (the default) the pages are rendered by the server.

**Solution:** Use `bun run dev`. `dev:frontend` is for SPA projects (`RSC_ENABLED=false`).

### Problem: Hot Reload Not Working

**Solution:**

```bash
# Stop the dev server (Ctrl+C) and make sure no old process holds port 3000 (see above)
# Restart
bun run dev
```

## API/Request Issues

### Problem: 400 `CSRF_TOKEN_MISSING`

**Cause:** Every request that writes needs the CSRF token. In the browser every `fetch` to this site sends it by itself, also from libraries, with or without pages on the server. `XMLHttpRequest`, curl and other servers do not.

**Solution:** Get a token at `GET /api/__csrf` and send it in the `x-csrf-token` header with the cookie, or authenticate with `Authorization: Bearer` and no cookie. See [REST Auth](../resources/rest-auth.md).

### Problem: 403 on `/api/rooms/*` or `/api/live/stats`

**Cause:** In production these routes only accept `Authorization: Bearer <LIVE_API_TOKEN>`.

**Solution:** Set `LIVE_API_TOKEN` and send it. In development they are open.

### Problem: Login Works Locally but Not on the Server

**Cause:** In production the session cookie is `Secure`, and browsers drop it on plain `http://` (except on `localhost`).

**Solution:** Serve the site over HTTPS. Behind a proxy that does the TLS, set `TRUST_PROXY=true`. Only for a test without HTTPS: `SESSION_SECURE=false`.

### Problem: CORS Errors

**Symptom:** Browser console shows CORS policy errors.

**Note:** In the default setup everything is served from :3000 (same origin). CORS only matters when another origin (e.g. Vite directly on :5173) calls the backend.

**Verify API works:**

```bash
curl http://localhost:3000/api/health
```

**If CORS config needed** (read by `@core/config/system/server.config.ts`):

```bash
# .env
CORS_ORIGINS=http://localhost:3000,http://localhost:5173
CORS_CREDENTIALS=false   # with true, only origins from the list are allowed (never "*")
```

### Problem: 404 Not Found

**Check 1:** Route registration

```typescript
// Ensure route is registered in app/server/routes/index.ts
export const apiRoutes = new Elysia({ prefix: '/api' }).use(usersRoutes) // ← Must be registered
```

**Check 2:** Prefix stacking

```typescript
// If usersRoutes has prefix "/users"
// And apiRoutes has prefix "/api"
// Final URL is: /api/users
```

### Problem: Validation Errors

**Symptom:** Status 422 with `type: 'validation'`

**Solution:** Verify request matches schema:

```typescript
// Route expects:
body: t.Object({
  name: t.String({ minLength: 2 }),
  email: t.String({ format: 'email' }),
})

// Request must provide:
await api.users.post({
  name: 'Jo', // ← At least 2 chars
  email: 'jo@x.com', // ← Valid email format
})
```

## Build Issues

### Problem: A Variable of `.env` Is `undefined` in the Browser

**Cause:** Only variables that start with `VITE_` reach browser code, and `bun run build` fixes their value.

**Solution:** Rename it (`VITE_MAPS_KEY`), read it with `import.meta.env.VITE_MAPS_KEY` and restart or build again. Never do this with a secret.

### Problem: Build Fails with Import Errors

**Symptom:** `Cannot resolve './../../something'`

**Solution:** Use path aliases:

```typescript
// ❌ Wrong
import { api } from '../../../lib/eden-api'

// ✅ Correct
import { api } from '@client/src/lib/eden-api'
```

### Problem: "Código do servidor no navegador"

A client component (or a file it imports) takes a value from `app/server/`, `config/`, `bun:*` or a Node module. That code would be downloaded by every visitor, secrets included. The message shows the import chain. Pick one:

- only a type: `import type { Post } from '@server/posts'`
- a constant used on both sides: move it to `app/shared/`
- data: read it in the page (a server component) and pass it as a prop, or call an API route or a Server Action

The same goes for what is not a plain `import`: what a web worker imports, a file named in `new URL('...', import.meta.url)`, in a CSS `url(...)` or in `index.html` (images, fonts and media are fine in these last two), the `.env` files, and `?raw` or `?url` of a server file. Workers get no Server Actions: call an API route from there.
Live Components (`@server/live/...`) are allowed: the browser gets a stub without their methods. In SPA mode there are no Server Actions, so a `'use server'` file is refused too.

### Problem: "usa useState, que só funciona no navegador"

The file is running as a server component. Start it with `'use client'`, or move the interactive part to a file that does.

### Problem: Build Type Errors

**Solution:**

```bash
# Check types before build
bunx tsc --noEmit

# Clear and rebuild
rm -rf dist/ app/client/dist/
bun run build
```

### Problem: Assets Not Loading in Production

**Solution:** Pick the URL by the folder of the file:

```tsx
// app/client/src/assets/logo.png: import it (hashed name, long cache)
import logo from '../assets/logo.png'
<img src={logo} />

// app/client/public/logo.png: site root
<img src="/logo.png" />

// public/logo.png (project root): served by the API
<img src="/api/static/logo.png" />
```

## Plugin Issues

### Problem: Plugin Not Loading

**Check 1:** The plugin is imported and registered with `.use()` (there is no auto-discovery)

```typescript
// app/server/index.ts
import myPlugin from '../../plugins/my-plugin'

framework.use(myPlugin)
```

**Check 2:** NPM plugins require whitelist

```bash
# .env
PLUGINS_ALLOWED=plugin-name
```

**Check 3:** Plugin exports correctly

```typescript
// plugins/my-plugin/index.ts
import type { FluxStack } from '@core/plugins/types'

export default {
  name: 'my-plugin',
  setup: async (ctx) => {
    /* ... */
  },
} satisfies FluxStack.Plugin
```

### Problem: Plugin Blocked by Security

**Symptom:** The server stops with `PLUGIN_NOT_WHITELISTED` when an npm plugin is passed to `.use()`

**Solution:**

```bash
# Add to whitelist
bun run cli plugin:add plugin-name

# Or manually in .env
PLUGINS_ALLOWED=existing-plugins,new-plugin
```

### Problem: The Browser Part of a Plugin Stopped After Updating to 1.27

**Symptom:** At startup the server logs `O plugin 'x' manda código para o navegador como texto (clientHooks.register)`

**Cause:** Since 1.27 nothing reaches the browser as text: `context.clientHooks.register()` is still accepted, so the server starts, but it sends nothing

**Solution:** Move that code to a module of the plugin and import it in the project: [Browser Code](../resources/plugins-external.md#browser-code). For a plugin from npm, update it or ask who maintains it

## Frontend/React Issues

### Problem: State Not Updating After API Call

**Solution:** Ensure state setter is called:

```typescript
const createUser = async (userData: CreateUserRequest) => {
  const { data, error } = await api.users.post(userData)

  if (!error) {
    setUsers((prev) => [...prev, data.user]) // ← Don't forget!
  }
}
```

### Problem: Infinite Re-renders

**Cause:** useEffect without dependency array.

**Solution:**

```typescript
// ❌ Wrong - runs every render
useEffect(() => {
  loadUsers()
})

// ✅ Correct - runs once
useEffect(() => {
  loadUsers()
}, [])
```

### Problem: Old Response Overwrites the Screen

**Cause:** The component unmounted, or another request started, before the answer arrived.

**Solution:** Add cleanup:

```typescript
useEffect(() => {
  let mounted = true

  const loadData = async () => {
    const { data, error } = await api.users.get()
    if (mounted && !error && data) {
      setUsers(data.users)
    }
  }

  loadData()
  return () => {
    mounted = false
  }
}, [])
```

## Docker Issues

### Problem: Container Won't Start

**Check logs:**

```bash
docker logs <container-id>
```

**Common causes:**

1. `unhealthy` → `/api/ready` answers 503: the log says which check failed
2. Missing env vars → The image has no `.env`; docker-compose.yml reads it from the folder at start
3. Port conflict → Change exposed ports
4. Build failure → Rebuild image

### Problem: Docker Build Fails

The `Dockerfile` in the root builds from source; the one in `dist/` needs `bun run build` first and uses only that folder. If the build is
killed for lack of memory, pass `--build-arg BUILD_TYPE_CHECK=false` ([Deploy](../resources/deploy.md#memória-do-build)).

## Testing Issues

### Problem: Tests Can't Find Module

**Solution:** `bun test` reads the aliases of `tsconfig.json`: run it from the project root. `@client/` is `app/client/`, so use `@client/src/...`.

### Problem: Mocks Not Applied

**Solution:** Replace the module before importing who uses it:

```typescript
import { mock } from 'bun:test'
mock.module('@client/src/lib/eden-api', () => ({ api: {} }))
const { Component } = await import('./Component')
```

### Problem: `Cannot find package 'bun:sqlite'`

**Cause:** Vitest runs on Node.js, which does not have the modules of Bun. Projects created before 1.24 came with it.

**Solution:** Run the tests with `bun test`: it accepts test files that import from `vitest`.

## Quick Checklist

When something breaks:

1. **Check types:** `bunx tsc --noEmit`
2. **Check ports:** Is 3000 free?
3. **Check the server log:** plugin, config and render errors are there
4. **Check imports:** Using path aliases?
5. **Restart:** `bun run dev` fresh
6. **Clean:** `rm -rf node_modules && bun install`

## Related

- [Type Safety](../patterns/type-safety.md)
- [Anti-Patterns](../patterns/anti-patterns.md)
- [Routes with Eden Treaty](../resources/routes-eden.md)
