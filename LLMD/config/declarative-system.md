# Declarative Configuration System

**Version:** 1.26.0 | **Updated:** 2026-04-14

## Quick Facts

- Laravel-inspired schema-based configuration with automatic validation
- Type-safe config with full TypeScript inference
- Environment variable mapping with type casting
- Runtime reload support via `ReactiveConfig`
- The framework's fields live in `@core/config/system/*.config.ts`; you change a value in `.env`, never in those files
- Your project's own configs live in `config/*.config.ts`, exported from `config/index.ts`
- The files in `config/system/` only point to `@core/config/system/`, so `@config/system/auth.config` keeps working; `config/system/swagger.config.ts` is yours
- Core implementation: `@core/config/define.ts` (typed wrapper over the `@fluxstack/config` package)
- A field with a default value is never `undefined` in the inferred type, and an invalid value in the environment variable (`PORT=abc`, `DEBUG=maybe`, broken JSON) stops the boot with the variable name
- An empty variable (`PORT=`) counts as not set

## defineConfig Function

Creates a static configuration object from a schema:

```typescript
import { defineConfig, config } from '@core/config/define'

const appConfig = defineConfig({
  name: config.string('APP_NAME', 'MyApp', true),
  port: config.number('PORT', 3000, true),
  env: config.enum('NODE_ENV', ['development', 'production'] as const, 'development'),
})

// Type-safe access
appConfig.name // string
appConfig.port // number
appConfig.env // "development" | "production"
```

## ConfigField Types

### string

```typescript
{
  type: 'string',
  env: 'VAR_NAME',
  default: 'value',
  required: false
}

// Shorthand
config.string('VAR_NAME', 'default', false)  // 3rd argument: required
```

### number

```typescript
{
  type: 'number',
  env: 'PORT',
  default: 3000,
  required: true,
  validate: (value) => value > 0 && value < 65536
}

// Shorthand
config.number('PORT', 3000, true)
```

Casts string env vars to numbers automatically.

### boolean

```typescript
{
  type: 'boolean',
  env: 'ENABLE_FEATURE',
  default: false
}

// Shorthand
config.boolean('ENABLE_FEATURE', false)
```

Accepts `true`, `1`, `yes`, `on` and `false`, `0`, `no`, `off` (case-insensitive). Anything else is an error.

### array

```typescript
{
  type: 'array',
  env: 'ALLOWED_HOSTS',
  default: ['localhost']
}

// Shorthand
config.array('ALLOWED_HOSTS', ['localhost'])
```

Parses comma-separated strings: `"host1,host2,host3"` → `['host1', 'host2', 'host3']`

### object

```typescript
{
  type: 'object',
  env: 'METADATA',
  default: {}
}
```

Parses JSON strings from env vars. There is no `config.object` shorthand.

### enum

```typescript
{
  type: 'enum',
  env: 'NODE_ENV',
  values: ['development', 'production', 'test'] as const,
  default: 'development',
  validate: (value) => value !== 'test' || 'Test mode not allowed'
}

// Shorthand
config.enum('NODE_ENV', ['development', 'production'] as const, 'development')
```

Validates value is in allowed list. TypeScript infers union type.

## Validation

### Built-in Validation

- **Required fields**: Throws error if missing
- **Type casting**: Automatic conversion from env strings
- **Enum validation**: Ensures value in allowed list

### Custom Validation

```typescript
{
  type: 'number',
  env: 'PORT',
  default: 3000,
  validate: (value: number) => {
    if (value < 1 || value > 65535) {
      return 'Port must be between 1 and 65535'
    }
    return true
  }
}
```

Return `true` for valid, `false` or error string for invalid.

### Validation Errors

```typescript
// Throws on startup if validation fails:
// Configuração inválida:
//   - PORT precisa ser um número (campo 'port'); valor recebido: "abc"
//   - Falta a variável de ambiente APP_NAME (campo 'name')
//   - NODE_ENV precisa ser um destes valores: development, production (campo 'env'); valor recebido: "staging"
```

The text is for people and comes from `@fluxstack/config`: Portuguese in the version after 1.1.0, English
(`Configuration validation failed`, `Field 'name' is required: set APP_NAME`) in 1.1.0. Code that needs to react
compares codes, which only the newer package has: the error carries `code: 'CONFIG_INVALID'`, and each item of
`error.errors` has `field`, `env` (the variable, when the field has one) and a `code`:

| `code` | When |
| --- | --- |
| `REQUIRED` | required field without a value |
| `INVALID_TYPE` | the value is not a number, boolean or JSON object, as the field asks |
| `NOT_ALLOWED` | outside the list of an `enum` |
| `VALIDATION_FAILED` | refused by the field's `validate` |
| `TRANSFORM_FAILED` | the field's `transform` threw |

### Secrets in Error Messages

The error repeats the value it refused, on the terminal and on the dev error page. A value whose variable name contains `SECRET`, `TOKEN`, `KEY`, `PASSWORD`, `PASS`, `PRIVATE` or `CREDENTIAL` is hidden, and so is the password inside a URL. Portuguese names (`SENHA`, `CHAVE`, `SEGREDO`, `CREDENCIAL`, `PRIVADO`) count from the `@fluxstack/config` after 1.1.0. For any other name, mark the field:

```typescript
{
  type: 'string',
  env: 'PAGAMENTO_ASSINATURA',
  sensitive: true
}
```

## ReactiveConfig (Runtime Reload)

For configs that need runtime updates:

```typescript
import { defineReactiveConfig } from '@core/config/define'

const reactiveConfig = defineReactiveConfig({
  feature: config.boolean('FEATURE_FLAG', false),
})

// Access values
reactiveConfig.values.feature // false

// Watch for changes
const unwatch = reactiveConfig.watch((newConfig) => {
  console.log('Config updated:', newConfig.feature)
})

// Reload from environment
reactiveConfig.reload()

// Stop watching
unwatch()
```

See [runtime-reload.md](./runtime-reload.md) for detailed usage.

## Nested Configuration

Group related configs:

```typescript
import { defineNestedConfig } from '@core/config/define'

const serverConfig = defineNestedConfig({
  server: {
    port: config.number('PORT', 3000),
    host: config.string('HOST', 'localhost'),
  },
  cors: {
    origins: config.array('CORS_ORIGINS', ['http://localhost:3000']),
    credentials: config.boolean('CORS_CREDENTIALS', false),
  },
})

// Access nested
serverConfig.server.port // 3000
serverConfig.cors.origins // ['http://localhost:3000']
```

## Helper Functions

```typescript
import { config } from '@core/config/define'

// All helpers: (envVar, default, required)
config.string('VAR', 'default', false)
config.number('VAR', 42, true)
config.boolean('VAR', false)
config.array('VAR', ['item'])
config.enum('VAR', ['a', 'b'] as const, 'a')
```

## Custom Transformers

Apply custom logic to the raw value, before casting and validation:

```typescript
{
  type: 'string',
  env: 'API_URL',
  default: 'http://localhost:3000',
  transform: (value) => String(value).replace(/\/$/, '')  // value arrives as unknown
}
```

## Configuration Files

The framework's configs, in `@core/config/system/` (import them from `@config` or `@config/system/<name>.config`):

- `app.config.ts` - Application metadata
- `server.config.ts` - Server and CORS settings
- `client.config.ts` - Frontend configuration
- `build.config.ts` - Build settings
- `database.config.ts` - Database connection
- `plugins.config.ts` - Plugin system settings
- `monitoring.config.ts` - Monitoring token and slow request warning
- `jobs.config.ts` - Background jobs
- `logger.config.ts` - Logging
- `fluxstack.config.ts` - Joins all of them into `fluxStackConfig`
- `auth.config.ts` / `session.config.ts` - Auth and sessions
- `cache.config.ts` - Size of the in-memory caches
- `csrf.config.ts` - CSRF cookie and token
- `security.config.ts` - Security headers: HSTS, CSP, frame options

In your project, `config/system/swagger.config.ts` holds the texts of the API docs (introduction, groups and security
schemes). `app/server/index.ts` hands them to the plugin: `.use(swaggerPlugin.with({ intro, tags, securitySchemes }))`.

A value that must be the same for everyone who clones the project goes in `.env.example` (and in the platform's
variables in production). A field of your own goes in a file of your own:

```typescript
// config/shop.config.ts
import { config, defineConfig } from '@core/config/define'
export const shopConfig = defineConfig({ shipping: config.number('SHOP_SHIPPING', 20) })
```

## Type Inference

Full TypeScript type safety:

```typescript
const myConfig = defineConfig({
  port: config.number('PORT', 3000),
  env: config.enum('NODE_ENV', ['dev', 'prod'] as const, 'dev'),
})

// Inferred types:
myConfig.port // number
myConfig.env // "dev" | "prod"
```

## Related

- [Environment Variables](./environment-vars.md) - Complete env var reference
- [Runtime Reload](./runtime-reload.md) - ReactiveConfig usage patterns
