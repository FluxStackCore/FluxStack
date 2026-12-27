# Runtime Configuration Reload

**Version:** 1.23.0 | **Updated:** 2026-04-14

## Quick Facts

- `ReactiveConfig` enables runtime config updates without server restart
- Reads the process environment again when you call `reload()`; it does not watch variables nor read the `.env` file again
- Notifies listeners on reload
- For feature flags, rate limits, maintenance mode that **your code** checks
- Implementation: `config/system/runtime.config.ts`

## ReactiveConfig Class

### Creating Reactive Config

```typescript
import { defineReactiveConfig, config } from '@core/config/define'

const reactiveConfig = defineReactiveConfig({
  featureEnabled: config.boolean('FEATURE_FLAG', false),
  maxRequests: config.number('MAX_REQUESTS', 100),
})
```

### Accessing Values

```typescript
// Get all values
const values = reactiveConfig.values
console.log(values.featureEnabled) // false
console.log(values.maxRequests) // 100

// Get specific value
const enabled = reactiveConfig.get('featureEnabled')

// Check if value exists
if (reactiveConfig.has('featureEnabled')) {
  // ...
}
```

### Reloading Configuration

```typescript
// Reload from the process environment
const newConfig = reactiveConfig.reload()

// All watchers are notified automatically
```

### Watching for Changes

```typescript
// Register watcher
const unwatch = reactiveConfig.watch((newConfig) => {
  console.log('Config updated!')
  console.log('Feature enabled:', newConfig.featureEnabled)
  console.log('Max requests:', newConfig.maxRequests)
})

// Later: stop watching
unwatch()
```

## Runtime Config Example

`appRuntimeConfig` declares the settings below. The framework does not act on them: turning on `MAINTENANCE_MODE`
or changing `RATE_LIMIT_MAX` only has an effect if your code reads the value, as in the use cases.

```typescript
// config/system/runtime.config.ts
export const appRuntimeConfig = defineReactiveConfig({
  // Feature toggles
  enableSwagger: config.boolean('ENABLE_SWAGGER', true),
  enableMetrics: config.boolean('ENABLE_METRICS', false),
  enableDebugMode: config.boolean('DEBUG', false),

  // Rate limiting
  rateLimitEnabled: config.boolean('RATE_LIMIT_ENABLED', true),
  rateLimitMax: config.number('RATE_LIMIT_MAX', 100),
  rateLimitWindow: config.number('RATE_LIMIT_WINDOW', 60000),

  // Request settings
  requestTimeout: config.number('REQUEST_TIMEOUT', 30000),
  maxUploadSize: config.number('MAX_UPLOAD_SIZE', 10485760),

  // Maintenance mode
  maintenanceMode: config.boolean('MAINTENANCE_MODE', false),
  maintenanceMessage: config.string('MAINTENANCE_MESSAGE', 'System is under maintenance. Please try again later.'),
})

// Setup watcher
appRuntimeConfig.watch((newConfig) => {
  console.log('🔄 Runtime config reloaded')
  console.log('   Debug:', newConfig.enableDebugMode)
  console.log('   Maintenance:', newConfig.maintenanceMode)
})
```

## Use Cases

### Feature Flags

Toggle features without restart:

```typescript
// Check feature flag
if (appRuntimeConfig.values.enableDebugMode) {
  // Show extra information
}

process.env.DEBUG = 'true'
appRuntimeConfig.reload()
```

### Rate Limiting

Adjust rate limits dynamically:

```typescript
const { rateLimitMax, rateLimitWindow } = appRuntimeConfig.values

// Apply rate limit
if (requestCount > rateLimitMax) {
  throw new Error('Rate limit exceeded')
}

process.env.RATE_LIMIT_MAX = '200'
appRuntimeConfig.reload()
// New limit applied
```

### Maintenance Mode

Enable maintenance without downtime:

```typescript
import { Elysia } from 'elysia'
import { appRuntimeConfig } from '@config/system/runtime.config'

// Middleware check
export const maintenanceGuard = new Elysia().onRequest(() => {
  if (appRuntimeConfig.values.maintenanceMode) {
    return new Response(appRuntimeConfig.values.maintenanceMessage, {
      status: 503,
    })
  }
})

process.env.MAINTENANCE_MODE = 'true'
appRuntimeConfig.reload()
// Maintenance mode active
```

### Debug Mode

React to the change with a watcher:

```typescript
let verbose = appRuntimeConfig.values.enableDebugMode

appRuntimeConfig.watch((config) => {
  verbose = config.enableDebugMode
})

process.env.DEBUG = 'true'
appRuntimeConfig.reload() // Triggers the watcher
```

## Reload Mechanism

### How It Works

1. **Read the environment**: Values come from the process environment at that moment
2. **Validate**: If a value is invalid, `reload()` throws and the previous config stays
3. **Notify watchers**: Calls all registered watch callbacks
4. **Return new config**: Returns updated values

### Manual Reload

```typescript
// In your code
import { appRuntimeConfig } from '@config/system/runtime.config'

// Reload when needed
appRuntimeConfig.reload()
```

### Reload Endpoint

Protect it: anyone who can call it changes how the app behaves.

```typescript
// app/server/routes/admin.routes.ts
import { Elysia, t } from 'elysia'
import { appRuntimeConfig } from '@config/system/runtime.config'
import { auth } from '@server/auth/middleware'

export const adminRoutes = new Elysia({ prefix: '/admin' }).use(auth()).post(
  '/reload-config',
  async () => {
    const newConfig = appRuntimeConfig.reload()

    return {
      success: true,
      message: 'Configuration reloaded',
      config: {
        maintenanceMode: newConfig.maintenanceMode,
        debugMode: newConfig.enableDebugMode,
      },
    }
  },
  {
    detail: {
      tags: ['Admin'],
      summary: 'Reload runtime configuration',
    },
    response: t.Object({
      success: t.Boolean(),
      message: t.String(),
      config: t.Object({
        maintenanceMode: t.Boolean(),
        debugMode: t.Boolean(),
      }),
    }),
  },
)
```

## Watch Callbacks

### Multiple Watchers

```typescript
// Watcher 1: Update a flag
appRuntimeConfig.watch((config) => {
  verbose = config.enableDebugMode
})

// Watcher 2: Update metrics
appRuntimeConfig.watch((config) => {
  if (config.enableMetrics) {
    metricsCollector.start()
  } else {
    metricsCollector.stop()
  }
})

// Both called on reload
```

### Cleanup

```typescript
const unwatch1 = appRuntimeConfig.watch(callback1)
const unwatch2 = appRuntimeConfig.watch(callback2)

// Later: cleanup
unwatch1()
unwatch2()
```

### Error Handling

```typescript
appRuntimeConfig.watch((config) => {
  try {
    // Apply config changes
    applyRateLimits(config.rateLimitMax)
  } catch (error) {
    logger.error('Failed to apply config:', error)
  }
})
```

## Static vs Reactive Config

### Static Config (defineConfig)

```typescript
// Loaded once on startup
const serverConfig = defineConfig({
  port: config.number('PORT', 3000),
})

// Cannot reload
// serverConfig.reload() ❌ Not available
```

Use for:

- Server port/host
- Build settings
- Database connection
- Settings that require restart

### Reactive Config (defineReactiveConfig)

```typescript
// Can reload at runtime
const runtimeConfig = defineReactiveConfig({
  feature: config.boolean('FEATURE_FLAG', false),
})

// Can reload
runtimeConfig.reload() // ✅
```

Use for:

- Feature flags
- Rate limits
- Maintenance mode
- Debug settings
- Non-critical settings

## Performance Considerations

### Reload Cost

- Re-reads and re-validates all fields
- Notifies all watchers

### When to Reload

- On admin request (manual trigger)
- On schedule (cron job)
- NOT on every request (too expensive)

### Caching

```typescript
// Cache config values if accessed frequently
let cachedRateLimit = appRuntimeConfig.values.rateLimitMax

appRuntimeConfig.watch((config) => {
  cachedRateLimit = config.rateLimitMax
})

// Use cached value
if (requestCount > cachedRateLimit) {
  // ...
}
```

## Validation on Reload

Validation runs on every reload:

```typescript
const limits = defineReactiveConfig({
  maxRequests: {
    type: 'number' as const,
    env: 'MAX_REQUESTS',
    default: 100,
    validate: (value: number) => {
      if (value < 1) {
        return 'Max requests must be positive'
      }
      return true
    },
  },
})

process.env.MAX_REQUESTS = '-10'
limits.reload() // Throws and keeps the previous values
// ❌ Configuration validation failed:
//   - Max requests must be positive (got: -10)
```

## Integration with Plugins

Plugins can use reactive config:

```typescript
// plugins/my-plugin/index.ts
import type { Plugin } from '@core/plugins/types'
import { appRuntimeConfig } from '@config/system/runtime.config'

const myPlugin: Plugin = {
  name: 'my-plugin',
  version: '1.0.0',

  setup: async ({ logger }) => {
    // Watch for config changes
    appRuntimeConfig.watch((runtimeConfig) => {
      if (runtimeConfig.maintenanceMode) {
        logger.info('Maintenance mode on: disabling plugin features')
      }
    })
  },
}

export default myPlugin
```

## Related

- [Declarative System](./declarative-system.md) - Config schema and defineConfig
- [Environment Variables](./environment-vars.md) - All available env vars
- [Plugin System](../core/plugin-system.md) - Plugin lifecycle hooks
