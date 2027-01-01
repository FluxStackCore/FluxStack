# External Plugins

**Version:** 1.26.0 | **Updated:** 2026-04-14

## Quick Facts

- Plugins extend FluxStack with custom functionality
- Located in `plugins/[plugin-name]/` directory
- Use lifecycle hooks for integration
- Support declarative configuration system
- Can add CLI commands, routes, and middleware
- **Registration is always via `.use()` in `app/server/index.ts`**: there is no auto-discovery
- Plugin types come from **`@fluxstack/plugin-kit`**; `@core/plugins/types.ts` re-exports them with specialized generics
- `bun run cli make:plugin <name>` creates the basic files

## Plugin Structure

```
plugins/my-plugin/
├── index.ts              # Main plugin file (required)
├── package.json          # Only to publish on npm
├── config/
│   └── index.ts         # Plugin configuration
├── server/
│   ├── index.ts         # Server-side code
│   └── middleware.ts    # Middleware
├── client/
│   └── index.ts         # Client-side code
└── cli/
    └── commands.ts      # CLI commands
```

## Basic Plugin Template

```typescript
// plugins/my-plugin/index.ts
import type { FluxStack, PluginContext } from '@core/plugins/types'
import { Elysia } from 'elysia'

export const myPlugin: FluxStack.Plugin = {
  name: 'my-plugin',
  version: '1.0.0',
  description: 'My custom plugin',
  author: 'Your Name',
  priority: 'normal',
  category: 'utility',
  tags: ['custom', 'utility'],
  dependencies: [],

  setup: async (context: PluginContext) => {
    context.logger.info('My plugin initialized')

    // Initialize plugin services
    // Register middleware
    // Setup database connections
  },

  onServerStart: async (context: PluginContext) => {
    context.logger.info('Server started with my plugin')
  },

  onRequest: async (requestContext) => {
    // Process incoming requests
  },

  onResponse: async (responseContext) => {
    // Process outgoing responses
  },
}

export default myPlugin
```

## Plugin Interface

```typescript
interface Plugin {
  // Metadata
  name: string
  version?: string
  description?: string
  author?: string
  dependencies?: string[]
  priority?: number | 'highest' | 'high' | 'normal' | 'low' | 'lowest'
  category?: string
  tags?: string[]

  plugin?: unknown // Elysia sub-app with routes
  requestBody?: boolean // true = fill context.body in request hooks

  // Lifecycle hooks
  setup?: (context: PluginContext) => void | Promise<void>
  onConfigLoad?: (context: ConfigLoadContext) => void | Promise<void>
  onBeforeServerStart?: (context: PluginContext) => void | Promise<void>
  onServerStart?: (context: PluginContext) => void | Promise<void>
  onAfterServerStart?: (context: PluginContext) => void | Promise<void>
  onBeforeServerStop?: (context: PluginContext) => void | Promise<void>
  onServerStop?: (context: PluginContext) => void | Promise<void>

  // Request/Response hooks
  onRequest?: (context: RequestContext) => void | Promise<void>
  onBeforeRoute?: (context: RequestContext) => void | Promise<void>
  onAfterRoute?: (context: RouteContext) => void | Promise<void>
  onBeforeResponse?: (context: ResponseContext) => void | Promise<void>
  onResponse?: (context: ResponseContext) => void | Promise<void>
  onRequestValidation?: (context: ValidationContext) => void | Promise<void>
  onResponseTransform?: (context: TransformContext) => void | Promise<void>

  // Error handling
  onError?: (context: ErrorContext) => void | Promise<void>

  // Build hooks
  onBeforeBuild?: (context: BuildContext) => void | Promise<void>
  onBuild?: (context: BuildContext) => void | Promise<void>
  onBuildAsset?: (context: BuildAssetContext) => void | Promise<void>
  onBuildComplete?: (context: BuildContext) => void | Promise<void>
  onBuildError?: (context: BuildErrorContext) => void | Promise<void>

  // CLI commands
  commands?: CliCommand[]
}
```

## Lifecycle Hooks

### setup

Called during plugin initialization, before server starts:

```typescript
setup: async (context: PluginContext) => {
  // Initialize services
  const service = new MyService(context.config)

  // Keep it in module scope for access in other hooks
  myService = service

  context.logger.info('Plugin initialized')
}
```

### onServerStart

Called during startup, after `setup` and just before the port opens:

```typescript
onServerStart: async (context: PluginContext) => {
  context.logger.info('Server started')

  // Start background tasks
  // Connect to external services
  // Initialize monitoring
}
```

### onRequest

Process incoming requests:

```typescript
onRequest: async (requestContext) => {
  // Log request
  console.log(`${requestContext.method} ${requestContext.path}`)

  // Authenticate user
  const user = await authenticateRequest(requestContext)
  requestContext.user = user
}
```

### onResponse

Called after an Elysia route answers. Pages and refused requests do not pass here:

```typescript
onResponse: async (responseContext) => {
  // Log response
  console.log(`${responseContext.statusCode} - ${responseContext.duration}ms`)

  // Track metrics
  if (responseContext.user) {
    trackUserActivity(responseContext.user, responseContext.path)
  }
}
```

### onError

Handle errors:

```typescript
onError: async (errorContext) => {
  // Log error
  console.error('Request error:', errorContext.error)

  // Send to error tracking service
  await sendToSentry(errorContext.error)
}
```

Leave `errorContext.handled` alone in a logging hook: setting it to `true` keeps the
remaining plugins from seeing the error.

## Plugin Configuration

Use declarative config system:

```typescript
// plugins/my-plugin/config/index.ts
import { defineConfig, config } from '@core/config/define'

const myPluginConfigSchema = {
  enabled: config.boolean('MY_PLUGIN_ENABLED', true),
  apiKey: config.string('MY_PLUGIN_API_KEY', '', true), // required
  timeout: config.number('MY_PLUGIN_TIMEOUT', 5000, false),
  features: config.array('MY_PLUGIN_FEATURES', ['feature1', 'feature2']),
}

export const myPluginConfig = defineConfig(myPluginConfigSchema)
export type MyPluginConfig = typeof myPluginConfig
export default myPluginConfig
```

Use in plugin:

```typescript
// plugins/my-plugin/index.ts
import { myPluginConfig } from './config'

export const myPlugin: FluxStack.Plugin = {
  name: 'my-plugin',

  setup: async (context) => {
    if (!myPluginConfig.enabled) {
      context.logger.info('Plugin disabled')
      return
    }

    const service = new MyService({
      apiKey: myPluginConfig.apiKey,
      timeout: myPluginConfig.timeout,
    })
  },
}
```

## Adding Routes (Elysia Plugin)

Plugins can add routes using Elysia:

```typescript
import { Elysia, t } from 'elysia'

export const myPlugin: FluxStack.Plugin = {
  name: 'my-plugin',

  plugin: new Elysia({ prefix: '/api/my-plugin', tags: ['MyPlugin'] })
    .get(
      '/status',
      () => ({
        status: 'ok',
        version: '1.0.0',
      }),
      {
        response: t.Object({
          status: t.String(),
          version: t.String(),
        }),
        detail: {
          summary: 'Plugin Status',
          description: 'Returns plugin status information',
        },
      },
    )

    .post(
      '/action',
      async ({ body }) => {
        // Handle action
        return { success: true }
      },
      {
        body: t.Object({
          data: t.String(),
        }),
        response: t.Object({
          success: t.Boolean(),
        }),
      },
    ),
}
```

## Browser Code

Publish it as a module (`exports['./client']`) and let the project import it:

```tsx
// app/client/src/components/MyPlugin.tsx, used in pages/_layout.tsx
'use client'
import { useEffect } from 'react'
import { startMyPlugin } from 'my-plugin/client'

export function MyPlugin() {
  useEffect(() => startMyPlugin(), [])
  return null
}
```

With `RSC_ENABLED=false`, import it in `app/client/src/main.tsx`. What needs the Live connection reads it from `useLiveComponents()`.

**Removed in 1.27:** `context.clientHooks.register('onEdenInit' | 'onLiveConnect', code)`, which sent the code as text and ran it with
`new Function`. The call is still accepted, so an old plugin does not stop the server, but nothing reaches the browser: at startup the
server logs an error that names the plugin. The route `/api/__plugins/client-hooks` and `app/client/src/lib/plugin-hooks.ts` are gone.
To move a plugin, turn the text into a function exported from its `./client` and call it from the project, as above. Inside the text,
`eden` was the API client: import `api` from `@client/src/lib/eden-api` in the project and pass it to the plugin. `upgrade` lists
every call it finds in `plugins/` and `app/server/`, with file and line.

The CSRF token needs none of this: every `fetch` that writes to this site already carries it (`@core/client/csrf-fetch.ts`).

## Adding CLI Commands

```typescript
// plugins/my-plugin/cli/my-command.ts
import type { CliCommand } from '@core/plugins/types'

export const myCommand: CliCommand = {
  name: 'my:command',
  description: 'Does something useful',
  usage: 'bun run cli my:command [options]',
  examples: ['bun run cli my:command --option value'],
  options: [
    {
      name: 'option',
      short: 'o',
      description: 'An option',
      type: 'string',
      required: false,
    },
  ],
  handler: async (args, options, context) => {
    context.logger.info('Running my command')

    // Access config
    const config = context.config

    // Perform action
    console.log('Option value:', options.option)
  },
}
```

Register in plugin:

```typescript
import { myCommand } from './cli/my-command'

export const myPlugin: FluxStack.Plugin = {
  name: 'my-plugin',
  commands: [myCommand],
}
```

## Middleware Pattern

Create reusable middleware:

```typescript
// plugins/my-plugin/server/middleware.ts
export class MyMiddleware {
  constructor(private config: Record<string, unknown>) {}

  async handle(requestContext: RequestContext) {
    // Validate request
    if (!this.validateRequest(requestContext)) {
      throw new Error('Invalid request')
    }

    // Add data to context
    requestContext.user = await this.getUser(requestContext)
  }

  private validateRequest(context: RequestContext): boolean {
    // Validation logic
    return true
  }

  private async getUser(context: RequestContext) {
    // Get user from headers
    return { id: 1, name: 'User' }
  }
}
```

Use in plugin:

```typescript
import { MyMiddleware } from './server/middleware'

export const myPlugin: FluxStack.Plugin = {
  name: 'my-plugin',

  setup: async (context) => {
    const middleware = new MyMiddleware(myPluginConfig)
    middlewareInstance = middleware
  },

  onRequest: async (requestContext) => {
    await middlewareInstance?.handle(requestContext)
  },
}
```

## Package.json (npm)

```json
{
  "name": "@fluxstack/my-plugin",
  "version": "1.0.0",
  "description": "My FluxStack plugin",
  "main": "index.ts",
  "types": "index.ts",
  "exports": {
    ".": {
      "import": "./index.ts",
      "types": "./index.ts"
    },
    "./server": {
      "import": "./server/index.ts",
      "types": "./server/index.ts"
    },
    "./client": {
      "import": "./client/index.ts",
      "types": "./client/index.ts"
    }
  },
  "keywords": ["fluxstack", "plugin"],
  "author": "Your Name",
  "license": "MIT",
  "dependencies": {
    "@fluxstack/plugin-kit": "^0.5.0"
  }
}
```

## Plugin Dependencies

Declare dependencies on other plugins:

```typescript
export const myPlugin: FluxStack.Plugin = {
  name: 'my-plugin',
  dependencies: ['crypto-auth', 'database'],

  setup: async (context) => {
    // Dependencies are loaded first
    // Access other plugin services
    // Import the other plugin's exported service instead of using globals
    const authService = getCryptoAuthService()
  },
}
```

## Plugin Priority

Control load order with priority:

```typescript
export const myPlugin: FluxStack.Plugin = {
  name: 'my-plugin',
  priority: 750, // Higher = loads first
  // or use named priorities:
  // priority: 'highest' | 'high' | 'normal' | 'low' | 'lowest'
}
```

Load order:

`highest` = 1000, `high` = 750, `normal` = 500 (default), `low` = 250, `lowest` = 0. Dependencies always load before the
plugins that need them.

## Security Considerations

### Plugin Whitelist

Plugins whose `name` looks like an npm package (`@scope/...` or `fluxstack-plugin-*`) must be listed in `PLUGINS_ALLOWED`:

```bash
# .env
PLUGINS_ALLOWED=@acme/billing,fluxstack-plugin-audit
```

Without it, `.use()` throws `PLUGIN_NOT_WHITELISTED`. Project plugins with a simple name (`my-plugin`) do not need it.
The check uses the `name` in the plugin object, not the package name.

### Validate Input

Always validate user input in plugin routes:

```typescript
.post("/action", async ({ body, set }) => {
  if (!body.data || typeof body.data !== 'string') {
    set.status = 400
    return { error: 'Invalid data' }
  }
  
  // Process validated data
}, {
  body: t.Object({
    data: t.String({ minLength: 1, maxLength: 1000 })
  })
})
```

### Secure Configuration

Never expose sensitive config in responses:

```typescript
// ❌ BAD
.get("/config", () => myPluginConfig)

// ✅ GOOD
.get("/config", () => ({
  enabled: myPluginConfig.enabled,
  features: myPluginConfig.features
  // Don't expose apiKey or secrets
}))
```

## Testing Plugins

```typescript
// plugins/my-plugin/__tests__/plugin.test.ts
import { describe, it, expect, mock } from 'bun:test'
import type { PluginContext } from '@core/plugins/types'
import { myPlugin } from '../index'

describe('MyPlugin', () => {
  it('should have correct metadata', () => {
    expect(myPlugin.name).toBe('my-plugin')
    expect(myPlugin.version).toBe('1.0.0')
  })

  it('should initialize correctly', async () => {
    const mockContext = {
      config: {},
      logger: { info: mock() },
      app: {},
      utils: {},
    }

    await myPlugin.setup?.(mockContext as unknown as PluginContext)

    expect(mockContext.logger.info).toHaveBeenCalled()
  })
})
```

## Real Examples

- [`@core/plugins/built-in/swagger`](../../core/plugins/built-in/swagger): mounts routes from `setup`
- `@fluxstack/plugin-csrf-protection`: request validation and cookie
- `@fluxstack/plugin-crypto-auth`: login with Ed25519 signatures. Optional: `bun run cli plugin:add @fluxstack/plugin-crypto-auth`

## Plugin Registration

```typescript
// app/server/index.ts
import { myPlugin } from '../../plugins/my-plugin'

framework.use(myPlugin)
```

Built-in, project and npm plugins are all registered this way.

## Critical Rules

**ALWAYS:**

- Export plugin as default export
- Use declarative config system
- Validate all user input
- Handle errors gracefully
- Document plugin hooks and dependencies
- Test plugin functionality

**NEVER:**

- Modify core framework files
- Expose sensitive configuration
- Block server startup in setup hook
- Ignore security best practices
- Forget to cleanup in onServerStop

## Related

- [Plugin System](../core/plugin-system.md)
- [Plugin Hooks Reference](../reference/plugin-hooks.md)
- [Configuration System](../config/declarative-system.md)
- [CLI Commands](../reference/cli-commands.md)
