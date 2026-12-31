# Routes with Eden Treaty

**Version:** 1.26.0 | **Updated:** 2026-12-27

## Quick Facts

- Routes use Elysia with `t.Object()` validation schemas
- **Response schemas are REQUIRED**: they validate what leaves the server, document the route and describe each error status
- **`detail` is REQUIRED** (`summary`, `description`, `tags`): in the framework repository, `tests/integration/api/documentation.test.ts` fails without it
- Frontend gets automatic type inference via Eden Treaty
- Route grouping uses `prefix` option
- Validation happens automatically via schemas

## Route Definition Pattern

```typescript
import { Elysia, t } from 'elysia'

export const usersRoutes = new Elysia({ prefix: '/users', tags: ['Users'] }).get(
  '/',
  async () => {
    // Handler logic
    return { success: true, users: [], count: 0 }
  },
  {
    detail: {
      summary: 'Get All Users',
      description: 'Retrieves a list of all registered users',
      tags: ['Users', 'CRUD'],
    },
    response: t.Object({
      success: t.Boolean(),
      users: t.Array(UserSchema),
      count: t.Number(),
    }),
  },
)
```

## Schema Definition

Define schemas at the top of route files:

```typescript
const UserSchema = t.Object(
  {
    id: t.Number(),
    name: t.String(),
    email: t.String(),
  },
  {
    description: 'User object',
  },
)

const CreateUserRequestSchema = t.Object(
  {
    name: t.String({ minLength: 2, description: 'User name (minimum 2 characters)' }),
    email: t.String({ format: 'email', description: 'Valid email address' }),
  },
  {
    description: 'Request body for creating a new user',
  },
)
```

## Response Schema (REQUIRED!)

**Every route MUST define a response schema**, one per status it returns:

```typescript
.get('/users', async () => {
  return { success: true, users: [] }
}, {
  response: t.Object({
    success: t.Boolean(),
    users: t.Array(UserSchema)
  })
})
```

Without it Eden Treaty still infers the success type from the handler, but nothing checks the response at runtime and Swagger shows no response.

## Multiple Status Code Responses

Use `status()`: TypeScript checks each body against the schema of that status.

```typescript
.post('/', async ({ body, status }) => {
  const result = await UsersController.createUser(body)

  return result.success
    ? status(201, { success: true, user: result.user })
    : status(409, { success: false, error: result.error })
}, {
  body: CreateUserRequestSchema,
  response: {
    201: t.Object({
      success: t.Literal(true),
      user: UserSchema
    }),
    409: t.Object({
      success: t.Literal(false),
      error: t.String()
    })
  }
})
```

A body that does not match the schema never reaches the handler: the answer is 422 with `{ success: false, error, property, errors, ... }`.

A **response** that does not match its schema is a bug in the route: the visitor gets a 500, and the field and the reason (never the value) go to the log and to [`onError`](./monitoring.md).

`throw status(403, body)` works like `return status(403, body)`, from any function the route calls, but TypeScript does not check the body.

## Sending the Answer in Pieces

A generator route sends each `yield` as soon as it is ready:

```typescript
.get('/export', async function* () {
  for await (const line of lines()) yield line // an error here drops the connection
})
```

The status has already left by then, so an error in the middle cannot become a 500: it goes to [`onError`](./monitoring.md) and the connection drops, so the client knows a part is missing. Before the first `yield`, it is an ordinary 500.

## Compression

In production, objects, arrays and text of 1 KB or more leave compressed (`br` or `gzip`). Nothing to configure, but know what is left alone:

- a `Response` you build yourself, generators, files and anything with an `ETag`
- `/api/auth/*`, `/api/__csrf` and answers that set a cookie
- requests that start on another site

**Does your route return a secret next to text the visitor controls** (an API key beside a search term)? Compressed together, the size of the answer helps to guess the secret (BREACH). Send `Cache-Control: no-store`, which a secret needs anyway, and it is not compressed:

```typescript
.get('/keys', ({ set }) => {
  set.headers['Cache-Control'] = 'no-store'
  return listKeys()
})
```

`HTTP_COMPRESSION=false` turns off pages and API, to leave it to the proxy.

## Route Parameters

```typescript
.get('/:id', async ({ params, status }) => {
  const result = await UsersController.getUserById(Number(params.id))
  return result.success ? result : status(404, { success: false, error: result.error })
}, {
  params: t.Object({
    id: t.String({ description: 'User ID' })
  }),
  response: {
    200: GetUserResponseSchema,
    404: ErrorResponseSchema
  }
})
```

## Request Body Validation

```typescript
.post('/', async ({ body }) => {
  // body is automatically validated against schema
  const user = await createUser(body)
  return { success: true, user }
}, {
  body: t.Object({
    name: t.String({ minLength: 2 }),
    email: t.String({ format: 'email' })
  }),
  response: CreateUserResponseSchema
})
```

## Route Grouping

```typescript
// Main API routes with prefix
export const apiRoutes = new Elysia({ prefix: '/api' })
  .get('/health', () => ({ status: 'ok' }), {
    response: t.Object({ status: t.String() }),
  })
  // Register sub-routes
  .use(usersRoutes)
  .use(postsRoutes)
```

## Frontend Usage (Eden Treaty)

The frontend gets the types from the routes:

```typescript
import { api } from '@client/src/lib/eden-api'

// GET request - types inferred from the route
const { data, error } = await api.users.get()
// data: the 2xx body, or null when the request failed
// error: { status, value } | null

// POST request - body type inferred from body schema
const { data, error } = await api.users.post({
  name: 'John Doe',
  email: 'john@example.com',
})
// TypeScript validates body matches CreateUserRequestSchema

// Path parameters
const { data } = await api.users({ id: '123' }).get()

// Query parameters (the route must declare a `query` schema; /api/users has none)
const { data } = await api.posts.get({
  query: { page: 1, limit: 10 },
})
```

### Handling Errors

Every error of the API is JSON in one format, also for an unknown address, malformed JSON and an unexpected failure:

```typescript
{ success: false, error: string, message?: string } // plus own fields, such as `errors` in a 422
```

`error` is a short name (`NOT_FOUND`) or the sentence itself; when it is a name, `message` has the sentence.
`getErrorMessage(error)` from `eden-api.ts` picks the right one. Answer errors of your routes in the same format.

The body is in `error.value`, typed by `error.status`:

```typescript
const { data, error } = await api.users.post({ name, email })

if (error) {
  if (error.status === 409) return showMessage(error.value.error) // typed by the 409 schema
  return showMessage('Could not create the user') // 422 validation, network, ...
}

data.user.name // no longer null here
```

## Type Flow Diagram

```
Backend Route Definition
  ↓
t.Object() Schema (response, per status)
  ↓
Eden Treaty Type Inference
  ↓
Frontend api.users.get()
  ↓
Typed { data, error }
```

## Common Validation Types

```typescript
// String validations
t.String({ minLength: 2, maxLength: 100 })
t.String({ format: 'email' })
t.String({ pattern: '^[a-z]+$' })

// Number validations
t.Number({ minimum: 0, maximum: 100 })
t.Integer()

// Arrays
t.Array(t.String())
t.Array(UserSchema, { minItems: 1 })

// Optional fields
t.Optional(t.String())

// Unions (multiple types)
t.Union([
  t.Object({ success: t.Literal(true), data: t.Unknown() }),
  t.Object({ success: t.Literal(false), error: t.String() }),
])

// Enums
t.Union([t.Literal('active'), t.Literal('inactive')])
```

## OpenAPI Documentation

The `detail` object generates OpenAPI/Swagger documentation:

```typescript
.get('/users', handler, {
  detail: {
    summary: 'Get All Users',
    description: 'Retrieves a list of all registered users',
    tags: ['Users', 'CRUD']
  },
  response: ResponseSchema
})
```

Access Swagger UI at `/swagger` when server is running. The text of each group (tag) is in `config/system/swagger.config.ts`: add an entry there for a new tag. `app/server/index.ts` hands those texts to the plugin (`swaggerPlugin.with({ intro, tags, securitySchemes })`).

## Critical Rules

**ALWAYS:**

- Define response schema and `detail` for every route
- Use `t.Object()` for validation
- Return `status(code, body)` for non-200 responses
- Define schemas at file top for reusability

**NEVER:**

- Omit response schema (no validation, no documentation)
- Use plain objects without `t.Object()`
- Forget to validate user input
- Mix route logic with business logic (use controllers)

## Related

- [Controllers & Services](./controllers.md)
- [Type Safety Patterns](../patterns/type-safety.md)
- [Anti-Patterns](../patterns/anti-patterns.md)
