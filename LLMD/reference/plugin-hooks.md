# Plugin Hooks Reference

**Version:** 1.26.0 | **Updated:** 2026-04-14

## Quick Facts

- Canonical type definitions live in **`@fluxstack/plugin-kit`** (external package)
- `@core/plugins/types.ts` is a **thin shim** that re-exports from `@fluxstack/plugin-kit` with `FluxStackConfig` specialized into the generics — existing `import ... from '@core/plugins/types'` call sites keep working unchanged
- Execution order follows plugin priority (highest → lowest)
- All hooks receive typed contexts
- Hooks can be async (return Promise)

## Hook Categories

1. **Lifecycle Hooks** - Server startup/shutdown
2. **Request Pipeline Hooks** - HTTP request/response processing
3. **Build Pipeline Hooks** - Build process events
4. **Plugin System Hooks** - Plugin registration events

## Execution Order

### Server Startup Sequence

```
onConfigLoad → setup → onBeforeServerStart → onServerStart → onAfterServerStart
```

### Request Processing Sequence

```
onRequest → onRequestValidation → onBeforeRoute → [handler] → onAfterRoute → onBeforeResponse → onResponseTransform → onResponse
```

The hooks after `[handler]` only run for Elysia routes. RSC pages, Vite assets and refused requests are answered in
`onBeforeRoute` or before and skip them.

### Error Handling

```
[error occurs] → onError → error response
```

### Server Shutdown Sequence

```
onBeforeServerStop → onServerStop
```

### Build Sequence

```
onBeforeBuild → onBuild → onBuildAsset (per asset) → onBuildComplete
[on error] → onBuildError
```

`bun run build` does not load the plugins of `app/server/index.ts`, so their build hooks do not run. See
[Build Hooks](../core/build-system.md#build-hooks).

## Lifecycle Hooks

| Hook                  | Context             | When Called                                    | Use Case                                   |
| --------------------- | ------------------- | ---------------------------------------------- | ------------------------------------------ |
| `setup`               | `PluginContext`     | During `listen()`, before the port opens       | Initialize plugin, register Elysia plugins |
| `onConfigLoad`        | `ConfigLoadContext` | Start of `listen()`, before `setup`            | Validate configuration                     |
| `onBeforeServerStart` | `PluginContext`     | Before server.listen()                         | Pre-flight checks, connections             |
| `onServerStart`       | `PluginContext`     | Routes mounted, port not open yet              | Start background tasks                     |
| `onAfterServerStart`  | `PluginContext`     | After every `onServerStart`, port not open yet | Last startup tasks                         |
| `onBeforeServerStop`  | `PluginContext`     | Before shutdown (reverse order)                | Start graceful shutdown                    |
| `onServerStop`        | `PluginContext`     | Server stopped                                 | Cleanup connections, resources             |

### Context Types

```typescript
interface PluginContext {
  config: FluxStackConfig
  logger: Logger
  app: unknown // The Elysia app instance (narrow it with getElysiaApp(context))
  utils: PluginUtils
  registry?: unknown
  clientHooks: PluginClientHooksAPI // Removed in 1.27: register() sends nothing and logs an error
}

interface ConfigLoadContext {
  config: FluxStackConfig
  envVars: Record<string, string | undefined>
  configPath?: string
}
```

### Example: Lifecycle Hook

```typescript
import type { FluxStack } from '@core/plugins/types'
import { getElysiaApp } from '@core/plugins/host-app'

const myPlugin: FluxStack.Plugin = {
  name: 'my-plugin',
  version: '1.0.0',

  setup: async (context) => {
    context.logger.info('Plugin initializing')

    // Register Elysia plugin
    getElysiaApp(context).use(myElysiaPlugin())
  },

  onAfterServerStart: ({ config, logger }) => {
    logger.info(`Server will listen on port ${config.server.port}`)
  },
}
```

## Request Pipeline Hooks

| Hook                  | Context             | When Called        | Use Case                                                    |
| --------------------- | ------------------- | ------------------ | ----------------------------------------------------------- |
| `onRequest`           | `RequestContext`    | Request received   | Logging, rate limiting, auth check                          |
| `onRequestValidation` | `ValidationContext` | After `onRequest`  | Refuse with 400: set `isValid = false` and push to `errors` |
| `onBeforeRoute`       | `RequestContext`    | Before routing     | Answer early: set `handled` and `response`                  |
| `onAfterRoute`        | `RouteContext`      | After handler      | Logging, metrics                                            |
| `onBeforeResponse`    | `ResponseContext`   | Before sending     | Modify response, add headers                                |
| `onResponseTransform` | `TransformContext`  | Transform response | Replace it: set `transformed` and `response`                |
| `onResponse`          | `ResponseContext`   | Response ready     | Access logs, analytics                                      |
| `onError`             | `ErrorContext`      | On any error       | Error logging. It cannot change the response                |

### Context Types

```typescript
interface RequestContext {
  request: Request
  path: string
  method: string
  headers: Record<string, string>
  query: Record<string, string>
  params: Record<string, string>
  body?: unknown // Only filled if a plugin declares requestBody: true
  readBody?: () => Promise<unknown> // Reads the JSON body on demand
  user?: unknown
  startTime: number
  handled?: boolean
  response?: Response
}

interface ResponseContext extends RequestContext {
  response: Response
  statusCode: number
  duration: number
  size?: number
}

interface ValidationContext extends RequestContext {
  errors: Array<{ field: string; message: string; code: string }>
  isValid: boolean
}

interface ErrorContext extends RequestContext {
  error: Error
  duration: number
  handled: boolean
}

interface RouteContext extends RequestContext {
  route?: string
  handler?: Function
  params: Record<string, string>
}

interface TransformContext extends ResponseContext {
  transformed: boolean
  originalResponse?: Response
}
```

### Example: Request Hook

```typescript
import type { FluxStack } from '@core/plugins/types'

const authPlugin: FluxStack.Plugin = {
  name: 'auth-plugin',

  // Hooks return nothing: mutate the context to pass data along
  onRequest: async (context) => {
    const token = context.headers['authorization']
    if (token) {
      // Validate token and attach user
      context.user = await validateToken(token)
    }
  },

  onError: ({ error, path, method }) => {
    console.error(`${method} ${path} failed: ${error.message}`)
  },
}
```

## Build Pipeline Hooks

| Hook              | Context             | When Called         | Use Case                       |
| ----------------- | ------------------- | ------------------- | ------------------------------ |
| `onBeforeBuild`   | `BuildContext`      | Before build starts | Setup, validation              |
| `onBuild`         | `BuildContext`      | Build in progress   | Custom build steps             |
| `onBuildAsset`    | `BuildAssetContext` | Per asset processed | Transform, optimize assets     |
| `onBuildComplete` | `BuildContext`      | Build finished      | Post-processing, notifications |
| `onBuildError`    | `BuildErrorContext` | Build failed        | Error reporting                |

### Context Types

```typescript
interface BuildContext {
  target: string
  outDir: string
  mode: 'development' | 'production'
  config: FluxStackConfig
}

interface BuildAssetContext {
  assetPath: string
  assetType: 'js' | 'css' | 'html' | 'image' | 'font' | 'other'
  size: number
  content?: string | Uint8Array
}

interface BuildErrorContext {
  error: Error
  file?: string
  line?: number
  column?: number
}
```

### Example: Build Hook

```typescript
import type { FluxStack } from '@core/plugins/types'

const optimizerPlugin: FluxStack.Plugin = {
  name: 'optimizer',

  onBuildAsset: ({ assetPath, assetType, size }) => {
    console.log(`Processing ${assetType}: ${assetPath} (${size} bytes)`)
  },

  onBuildComplete: ({ outDir, mode }) => {
    console.log(`Build complete: ${outDir} (${mode})`)
  },
}
```

## Plugin System Hooks

| Hook                 | Context                          | When Called                                         | Use Case       |
| -------------------- | -------------------------------- | --------------------------------------------------- | -------------- |
| `onPluginRegister`   | `PluginEventContext`             | `PluginRegistry.register()`; not called by `.use()` | Log, notify    |
| `onPluginUnregister` | `PluginEventContext`             | `PluginRegistry.unregister()`                       | Cleanup        |
| `onPluginError`      | `PluginEventContext & { error }` | A request hook of another plugin failed (not `onBeforeRoute` nor `onError`) | Error handling |

### Context Types

```typescript
interface PluginEventContext {
  pluginName: string
  pluginVersion?: string
  timestamp: number
  data?: unknown
}
```

## Plugin Utilities

Available via `context.utils`:

```typescript
interface PluginUtils {
  createTimer: (label: string) => { end: () => number }
  formatBytes: (bytes: number) => string
  isProduction: () => boolean
  isDevelopment: () => boolean
  getEnvironment: () => string
  createHash: (data: string) => string
  deepMerge: (target: Record<string, unknown>, source: Record<string, unknown>) => Record<string, unknown>
  validateSchema: (data: Record<string, unknown>, schema: PluginConfigSchema) => { valid: boolean; errors: string[] }
}
```

### Example: Using Utilities

```typescript
import type { FluxStack } from '@core/plugins/types'

let isProduction = false

const metricsPlugin: FluxStack.Plugin = {
  name: 'metrics',

  // `utils` only exists in lifecycle contexts (PluginContext): keep what you need
  setup: ({ utils }) => {
    isProduction = utils.isProduction()
  },

  // ResponseContext already carries the request duration (ms)
  onResponse: ({ duration }) => {
    if (isProduction) {
      sendMetric('request_duration', duration)
    }
  },
}
```

## Hook Priority

Plugins execute in priority order:

```typescript
type PluginPriority = 'highest' | 'high' | 'normal' | 'low' | 'lowest' | number

import type { FluxStack } from '@core/plugins/types'

const plugin: FluxStack.Plugin = {
  name: 'high-priority-plugin',
  priority: 'high', // or numeric: 750 (higher = earlier)
  // ...
}
```

| Priority  | Numeric | Order   |
| --------- | ------- | ------- |
| `highest` | 1000    | First   |
| `high`    | 750     | Second  |
| `normal`  | 500     | Default |
| `low`     | 250     | Fourth  |
| `lowest`  | 0       | Last    |

## Hook Execution Options

Only for `PluginManager.executeHook`. Hooks of plugins registered with `.use()` run in sequence, without these options.

```typescript
interface HookExecutionOptions {
  timeout?: number // Max execution time (ms)
  parallel?: boolean // Run hooks in parallel
  stopOnError?: boolean // Stop chain on error
  retries?: number // Retry on failure
}
```

## Complete Plugin Example

```typescript
import type { FluxStack } from '@core/plugins/types'

export const analyticsPlugin: FluxStack.Plugin = {
  name: 'analytics',
  version: '1.0.0',
  description: 'Request analytics and metrics',
  priority: 'high',

  setup: async ({ logger }) => {
    logger.info('Analytics plugin initialized')
  },

  onResponse: ({ path, method, statusCode, duration }) => {
    trackRequest({ path, method, statusCode, duration })
  },

  onError: ({ error, path }) => {
    trackError({ error: error.message, path })
  },
}
```

## Related

- [Plugin System](../core/plugin-system.md)
- [External Plugins](../resources/plugins-external.md)
- [Framework Lifecycle](../core/framework-lifecycle.md)
