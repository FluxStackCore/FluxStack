# Framework Lifecycle

**Version:** 1.26.0 | **Updated:** 2026-04-14

## Quick Facts

- Framework class: `FluxStackFramework` in `@core/framework/server.ts`
- Initialization: Constructor → Manual Plugin Registration (.use()) → Setup Hooks → Server Start
- Request flow: 7 hooks from request to response, plus `onError`
- Shutdown: Graceful with reverse-order plugin cleanup
- Plugin loading: Explicit registration via `.use()` with dependency-based topological sort

## Initialization Sequence

```mermaid
sequenceDiagram
    participant App as Application
    participant FW as FluxStackFramework
    participant PR as PluginRegistry
    participant Plugins as Plugins

    App->>FW: new FluxStackFramework()
    FW->>FW: Create Elysia app
    FW->>PR: new PluginRegistry()
    FW->>FW: setupCors()
    FW->>FW: setupSecurityHeaders()
    FW->>FW: setupHeadHandler()
    FW->>FW: setupHooks()
    FW->>FW: setupErrorHandling()

    App->>FW: .use(swaggerPlugin.with({ intro, tags, securitySchemes }))
    App->>FW: .use(liveComponentsPlugin)
    App->>FW: .use(csrfProtectionPlugin)
    App->>FW: .use(rscPlugin), .use(vitePlugin) (unless backend-only)
    loop For each .use()
        FW->>PR: registerSync(plugin)
        PR->>PR: Check whitelist, recalculate load order
    end
    
    App->>FW: listen()
    FW->>FW: Warn about removed variables
    loop For each plugin
        FW->>Plugins: onConfigLoad(context)
    end
    FW->>PR: validateDependencies()
    loop For each plugin (load order)
        FW->>Plugins: setup(context)
    end
    loop For each plugin (load order)
        FW->>Plugins: onBeforeServerStart(context)
    end
    loop For each plugin (load order)
        FW->>Plugins: Mount plugin routes
    end
    loop For each plugin (load order)
        FW->>Plugins: onServerStart(context)
    end
    loop For each plugin (load order)
        FW->>Plugins: onAfterServerStart(context)
    end
    
    FW->>FW: Open the port
    FW->>FW: Display startup banner
```

## Plugin Registration

All plugins are registered manually via `.use()` in `app/server/index.ts`. Auto-discovery was removed in `@fluxstack/plugin-kit@0.4.0` because it broke silently in production bundles (`dist/node_modules/` does not exist). Every plugin the app wants to enable must be explicitly imported and `.use()`-d.

**Current registration in `app/server/index.ts`:**

```typescript
import { FluxStackFramework } from '@core/server'
import { vitePlugin } from '@core/plugins/built-in/vite'
import { swaggerPlugin } from '@core/plugins/built-in/swagger'
import { rscPlugin, setRscCacheDriver } from '@core/plugins/built-in/rsc'
import { liveComponentsPlugin } from '@core/server/live'
import { csrfProtectionPlugin } from '@fluxstack/plugin-csrf-protection'
import { staticFilesPlugin } from '@core/server'
import { cacheManager } from '@server/cache'
import { appInstance } from '@server/app'
import { appConfig } from '@config'
import { swaggerIntro, swaggerSecuritySchemes, swaggerTags } from '@config/system/swagger.config'

const framework = new FluxStackFramework()
  // The texts of /swagger belong to the project
  .use(swaggerPlugin.with({ intro: swaggerIntro, tags: swaggerTags, securitySchemes: swaggerSecuritySchemes }))
  .use(liveComponentsPlugin)
  .use(csrfProtectionPlugin)
  .use(staticFilesPlugin)

// The page cache uses the same driver as the app cache
setRscCacheDriver(cacheManager.driver())

// RSC (SSR) and Vite only in full-stack mode
if (appConfig.mode !== 'backend-only') {
  framework.use(rscPlugin)
  framework.use(vitePlugin)
}

framework.routes(appInstance)
await framework.listen()
```

**Plugin loading phases:**

1. **Registration Phase** (during `.use()` calls):
   - Validate plugin structure and the npm whitelist (`PLUGINS_ALLOWED`); a refused plugin throws
   - Store in registry
   - Calculate load order (topological sort)

2. **Configuration Phase** (start of `listen()`):
   - Warn about `.env` variables the framework no longer reads
   - Execute `onConfigLoad` hooks in load order

3. **Setup Phase** (still in `listen()`, before the port opens):
   - Validate all dependencies exist
   - Execute `setup` hooks in load order
   - Execute `onBeforeServerStart` hooks
   - Mount plugin routes (if plugin has Elysia plugin)
   - Execute `onServerStart` hooks
   - Execute `onAfterServerStart` hooks

## Hook Execution Order

### Lifecycle Hooks

```
onConfigLoad → setup → onBeforeServerStart → onServerStart → onAfterServerStart
```

- **onConfigLoad**: Read the configuration before `setup`
- **setup**: Initialize plugin resources (databases, connections)
- **onBeforeServerStart**: Register routes, middleware
- **onServerStart**: Start background tasks
- **onAfterServerStart**: Last startup tasks

All five run before the port opens. An error in `setup` or in the server start hooks stops the boot.

### Request/Response Pipeline

```mermaid
graph TD
    A[Incoming Request] --> B[onRequest]
    B --> C[onRequestValidation]
    C --> D{Validation Failed?}
    D -->|Yes| E[Return 400 Error]
    D -->|No| F[onBeforeRoute]
    F --> G{Plugin Handled?}
    G -->|Yes| H[Return Plugin Response]
    G -->|No| I[Route Handler]
    I --> J[onAfterRoute]
    J --> K[onBeforeResponse]
    K --> L[onResponseTransform]
    L --> M[Log Request]
    M --> N[onResponse]
    N --> O[Return Response]
```

**Hook Execution Order:**

1. **onRequest**: Log request, authenticate, add context
2. **onRequestValidation**: Custom validation logic
3. **onBeforeRoute**: Handle request before routing (auth, caching)
4. **[Route Handler Executes]**
5. **onAfterRoute**: Access route params, log matched route
6. **onBeforeResponse**: Modify headers, status code
7. **onResponseTransform**: Replace the response (set `transformed = true` and `response`)
8. **[Automatic Request Logging]**
9. **onResponse**: Final logging, metrics collection

An `onRequest` in `app/server/app.ts` sees `/api` but not the pages, which answer in `onBeforeRoute`. For a rule that covers both
(redirects, closed areas, headers), use `defineProxy`: [request-rules.md](../resources/request-rules.md).

Steps 5 to 9 only run for answers of Elysia routes. Answers given before routing (RSC pages, Vite, refusals such as
CSRF) and errors skip these hooks. Pages and statuses 400+ are still logged.

### Error Handling Flow

```
Error Occurs → onError (each plugin) → Plugin Handled? → Return Response or Default Error
```

- Data outside the schema: 422 `{ success: false, error, type, on, property, message, summary, errors }`. It never has the value sent
- Unknown address: 404 `{ success: false, error: 'NOT_FOUND', message }`. Body that cannot be parsed: 400 with `error: 'PARSE'`
- `FluxStackError` instances use their status code and return `{ success: false, error: code, message }`. `message` is the text of the class for visitors, not the one you passed
- Other errors return 500 `{ success: false, error: 'INTERNAL_SERVER_ERROR', message, requestId }`, with the message generic in production
- A refusal by a plugin in `onRequestValidation` (such as CSRF): 400 `{ success: false, error, message, errors }`, with `error` and `message` of the first item
- `context.handled = true` in `onError` skips the remaining plugins; the client still gets the error response above

## Request Lifecycle Details

### CORS Setup

Applied via `onRequest` hook:

- Sets `Access-Control-Allow-Origin` to the request origin when it is in `CORS_ORIGINS`, plus `Vary: Origin`
- Sets `Access-Control-Allow-Methods`
- Sets `Access-Control-Allow-Headers`
- Answers OPTIONS preflight requests with 204

### CSRF

The CSRF plugin rejects writes without a token (400). The framework waives the token for:

- `Authorization: Bearer` requests **without cookies**
- Live Components sends over SSE/HTTP, which carry the connection secret in a header
- Server Action forms, whose origin was already checked

### HEAD Request Handling

A HEAD answers what the GET would, without the body: same status and headers, with `content-length` when the size is known.

### Request Timing

- The framework wraps every request (`observeRequest` in `@core/server/monitoring`): it creates the request scope with the id and the
  start time (`@core/utils/request-scope.ts`), counts the request by route pattern and runs the `after()` tasks when the response is out
- This also covers pages, refusals and errors, which skip the response hooks

## Shutdown Sequence

```mermaid
sequenceDiagram
    participant Signal as SIGTERM/SIGINT
    participant FW as FluxStackFramework
    participant Plugins as Plugins

    Signal->>FW: Shutdown signal
    FW->>FW: stop()
    loop For each plugin (reverse order)
        FW->>Plugins: onBeforeServerStop(context)
    end
    loop For each plugin (reverse order)
        FW->>Plugins: onServerStop(context)
    end
    FW->>FW: Set isStarted = false
    FW->>Signal: process.exit(0)
```

**Shutdown Hooks:**

1. The port closes: no new connections. No new [background job](../resources/background-jobs.md) starts.
2. **onBeforeServerStop**: end what never ends by itself (the Live Components close SSE and long polling here).
3. Requests in progress finish, then `after()` tasks and the jobs that were running (these until 1.5 s before the limit; then they go back to the queue).
4. **onServerStop**: Cleanup resources (close connections, save state)

After `SHUTDOWN_TIMEOUT_MS` (8 s) the process leaves anyway.

Background jobs start after the port opens. Unexpected errors go to the log and to [`onError()`](../resources/monitoring.md).

An unhandled promise rejection is logged with its stack and the server keeps running. An uncaught exception goes through the same shutdown and exits with code 1, for Docker or your supervisor to start another.

**Reverse Order**: Plugins shut down in reverse of load order to respect dependencies

## Plugin Context

Every plugin receives a `PluginContext` object:

```typescript
{
  config: FluxStackConfig,      // Full framework configuration
  logger: Logger,                // Plugin-specific logger
  app: unknown,                  // Elysia app instance (narrow with getElysiaApp(context))
  utils: PluginUtils,            // Utility functions
  registry?: unknown,            // Plugin registry reference
  clientHooks: PluginClientHooksAPI  // Removed in 1.27: register() sends nothing and logs an error
}
```

## Error Recovery

- Failures in request and response hooks are caught and logged, and the request continues. The exception is `onRequestValidation`: a check that broke refuses the request with 500
- `onPluginError` is called on the other plugins, except for failures in `onBeforeRoute` and `onError`
- A failure in `onConfigLoad` is only logged
- Failures in `setup`, `onBeforeServerStart`, `onServerStart` and `onAfterServerStart` stop the boot

## Performance Considerations

- Hooks execute sequentially (predictable order)
- Request timing tracked with minimal overhead
- Automatic cleanup of timing data

## Related

- [Plugin System](./plugin-system.md) - Plugin architecture details
- [Plugin Hooks Reference](../reference/plugin-hooks.md) - Complete hook list
- [Build System](./build-system.md) - Build lifecycle
