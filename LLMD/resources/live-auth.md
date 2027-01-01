# Live Components Authentication

**Version:** 1.26.0 | **Updated:** 2026-12-27

## Quick Facts

- **`publicActions` is the foundation** - Only whitelisted methods can be called remotely
- Declarative auth via `static auth` and `static actionAuth`
- Custom `authorize()` function for any logic (DB checks, plans, feature flags)
- Role-based (OR logic) and permission-based (AND logic) access control
- `$auth.session` — generic session data (user, bot, device, service — dev defines)
- Token always sent in an `AUTH` message (never in the URL)
- Auto re-mount when authentication changes
- `$auth` available on frontend with session data from server

## The Login of the Site

Whoever signs in at `/entrar`, `/api/auth/login` or with `login()` is signed in to the Live Components too, in every transport.
There is nothing to write:

```typescript
export class TaskBoard extends LiveComponent<State> {
  static auth = { required: true } // or { roles: ['admin'] }

  add(payload: { title: string }) {
    const { id, name } = this.$auth.session! // the account: toJSON() + id (text), roles, permissions
  }
}
```

- **Roles and permissions** come from `getRoles()` and `getPermissions()` of the account (`Authenticatable`). With `--db sqlite`,
  the role is the `role` column and `setRole(userId, 'admin')` changes it.
  Without `getPermissions()`, the permissions are the ones of the role: `ROLE_PERMISSIONS` in `app/server/auth/live.ts`, where `admin` has
  `users.delete` and `chat.admin`, the ones the examples ask for. Add yours there. Accounts kept in memory (no `--db`) have no role.
- **What happens to the session reaches the open screens**, in all tabs: signing out, `endAll(userId)` and a new password unmount what
  needs a login. After changing a role, name or password in your own code, call `await accountChanged(userId)`
  (`@server/auth/live`). Without the call, and when a session expires, it takes up to `AUTH_LIVE_CHECK_SECONDS` (60).
- Signing in or out in one tab signs the Live connection of the other tabs in or out.
- A rule kept in your database, such as being a member of a project, is yours to check: in `authorize`, in `onJoin` of the
  room and in the actions.

How it works (`app/server/auth/live.ts`): the page exchanges the session cookie for a single-use ticket
(`GET /api/auth/live-ticket`) and sends it when it connects. The connection itself never reads cookies, so another site that opens the
WebSocket gets an anonymous connection. It uses the session cookie: an application that only has bearer tokens needs a provider.

## Other Ways to Authenticate

For API keys, devices or another login system, use either or both:

### 1. Provider + `authenticate()` (framework-managed)

Global auth for the Live connection. All components share the same `$auth`.

```typescript
// Server: create provider
class JWTProvider implements LiveAuthProvider {
  readonly name = 'jwt'
  async authenticate(credentials: LiveAuthCredentials) {
    const decoded = jwt.verify(credentials.token, SECRET)
    return new AuthenticatedContext({
      id: decoded.sub,
      name: decoded.name,
      plan: decoded.plan,
      roles: decoded.roles,
      permissions: decoded.permissions,
    })
  }
}

// Server: register (import { registerAuthProvider } from '@core/server/live')
registerAuthProvider(new JWTProvider())

// Client: login
const { authenticate } = useLiveComponents()
await authenticate({ token: jwtToken })

// Client: logout. `reconnect()` does not log out: the last accepted credentials are sent again.
await authenticate({})

// Single-use or expiring credentials: a function, called on every connection
await authenticate(async () => ({ token: await getFreshToken() }))
```

### 2. Action + `$private` (component-managed)

Auth inside the component itself. No provider needed.

```typescript
// Server
export class LiveChat extends LiveComponent<
  { messages: Message[] }, // state: client reads/writes
  { loggedIn: boolean; userId: string } // $private: invisible to client
> {
  static publicActions = ['login', 'sendMessage'] as const

  async login(payload: { email: string; password: string }) {
    const user = await db.findByEmail(payload.email)
    if (!user) return { success: false }
    this.$private.loggedIn = true
    this.$private.userId = user.id
    return { success: true, name: user.name }
  }

  async sendMessage(payload: { text: string }) {
    if (!this.$private.loggedIn) throw new Error('Not authenticated')
    // ...
  }
}

// Client
const chat = Live.use(LiveChat)
const result = await chat.login({ email, password })
```

## Server-Side: Protected Components

### Basic Protection

```typescript
export class ProtectedChat extends LiveComponent<State> {
  static componentName = 'ProtectedChat'
  static publicActions = ['sendMessage'] as const
  static updatableFields = [] as const
  static defaultState = { messages: [] as string[] }

  static auth = { required: true }

  async sendMessage(payload: { text: string }) {
    const userId = this.$auth.session?.id
    return { success: true }
  }
}
```

### Role-Based Protection

```typescript
export class AdminPanel extends LiveComponent<State> {
  static componentName = 'AdminPanel'
  static publicActions = ['deleteUser'] as const
  static updatableFields = [] as const
  static defaultState = { users: [] }

  // OR logic: admin OR moderator
  static auth = { required: true, roles: ['admin', 'moderator'] }

  async deleteUser(payload: { userId: string }) {
    console.log(`${this.$auth.session?.id} deleting ${payload.userId}`)
    return { success: true }
  }
}
```

### Permission-Based Protection

```typescript
export class ContentEditor extends LiveComponent<State> {
  static componentName = 'ContentEditor'
  static publicActions = ['editContent'] as const
  static updatableFields = [] as const
  static defaultState = { content: '' }

  // AND logic: ALL permissions required
  static auth = { required: true, permissions: ['content.read', 'content.write'] }
}
```

### Custom `authorize()` Function

For any logic beyond roles/permissions — DB lookups, plan checks, feature flags, etc.

```typescript
export class ProDashboard extends LiveComponent<State> {
  static componentName = 'ProDashboard'
  static publicActions = ['getData'] as const

  static auth = {
    required: true,
    // Runs AFTER declarative checks (required, roles, permissions)
    authorize: async (auth) => {
      const plan = await db.getUserPlan(auth.session?.id)
      if (plan !== 'pro') {
        return { allowed: false, reason: 'Pro plan required' }
      }
      return true
    },
  }
}
```

### Per-Action Protection

```typescript
export class ModerationPanel extends LiveComponent<State> {
  static componentName = 'ModerationPanel'
  static publicActions = ['getReports', 'deleteReport', 'banUser'] as const

  static auth = { required: true }

  static actionAuth = {
    deleteReport: { permissions: ['reports.delete'] },
    banUser: { roles: ['admin', 'moderator'] },
  }
}

// Action authorize receives the payload
export class ProfilePanel extends LiveComponent<State> {
  static componentName = 'ProfilePanel'
  static publicActions = ['editProfile', 'adminDelete'] as const

  static actionAuth: LiveActionAuthMap = {
    editProfile: {
      // payload is unknown: narrow it before use
      authorize: (auth, payload) => auth.session?.id === (payload as { userId?: string }).userId,
    },
    adminDelete: {
      roles: ['admin'],
      authorize: async (auth, payload) => {
        if ((payload as { itemId?: string }).itemId === 'protected') {
          return { allowed: false, reason: 'Item is protected' }
        }
        return true
      },
    },
  }
}
```

### Reusable Auth Rules

Auth configs are plain objects — compose and reuse them:

```typescript
// auth/rules.ts
import type { LiveAuthContext } from '@fluxstack/live'

export const adminOnly = { required: true, roles: ['admin'] }
export const proOnly = {
  required: true,
  authorize: async (auth: LiveAuthContext) => {
    const plan = await db.getUserPlan(auth.session?.id)
    return plan === 'pro'
  },
}
export const ownerOnly = (field = 'userId') => ({
  authorize: (auth: LiveAuthContext, payload: unknown) =>
    auth.session?.id === (payload as Record<string, unknown> | undefined)?.[field],
})

// Components import and use
export class LiveAdminPanel extends LiveComponent<State> {
  static auth = adminOnly
  static actionAuth = { delete: ownerOnly('targetUserId') }
}
```

## Using `$auth` in Actions

```typescript
export class MyComponent extends LiveComponent<State> {
  async myAction() {
    // Session data (shape defined by your provider)
    const id = this.$auth.session?.id
    const name = this.$auth.session?.name
    const plan = this.$auth.session?.plan

    // Built-in helpers
    this.$auth.authenticated // boolean
    this.$auth.hasRole('admin') // boolean
    this.$auth.hasAnyRole(['admin', 'mod'])
    this.$auth.hasAllRoles(['user', 'verified'])
    this.$auth.hasPermission('chat.write')
    this.$auth.hasAllPermissions(['users.read', 'users.write'])
    this.$auth.hasAnyPermission(['chat.read', 'chat.write'])

    return { id }
  }
}
```

### `$auth` API

```typescript
interface LiveAuthContext {
  readonly authenticated: boolean
  readonly session?: LiveAuthSession // dev defines the shape
  readonly user?: LiveAuthSession // deprecated alias for session
  readonly token?: string
  readonly authenticatedAt?: number

  hasRole(role: string): boolean
  hasAnyRole(roles: string[]): boolean
  hasAllRoles(roles: string[]): boolean
  hasPermission(permission: string): boolean
  hasAnyPermission(permissions: string[]): boolean
  hasAllPermissions(permissions: string[]): boolean
}

interface LiveAuthSession {
  id: string
  roles?: string[]
  permissions?: string[]
  [key: string]: unknown // dev adds any fields
}
```

## State Security Levels

```
this.state       → client reads AND writes (bidirectional sync)
this.$private    → client NEVER sees (server-only)
this.$auth       → set by framework, immutable, read-only
```

Use `$private` for sensitive flags (loggedIn, internal IDs). Use `state` for display data. Never trust for security a `state` field listed in `static updatableFields`: the client writes those with `PROPERTY_UPDATE`. Without the list it writes none.

## Client-Side: Authentication

### Authenticate on Connection

```tsx
;<LiveComponentsProvider
  auth={{ token }} // Sent in an AUTH message on every (re)connection, never in the URL
  autoConnect={true}
>
  <App />
</LiveComponentsProvider>
```

### Dynamic Authentication

```tsx
function LoginForm() {
  const { authenticated, authenticate, $auth } = useLiveComponents()

  const handleLogin = async () => {
    const accepted = await authenticate({ token })
    // Accepted: components with AUTH_DENIED auto re-mount.
    // Refused: `false`, and the connection is now anonymous. Tell the user.
    if (!accepted) setError('Token recusado')
  }

  // Session data from the server
  console.log($auth.session?.name)

  const handleLogout = () => authenticate({}) // reconnect() would log in again
}
```

The last accepted credentials are sent again on every connection, so the user stays logged in after a drop, until `authenticate({})`. They are not kept across page loads: pass them in the provider's `auth` prop for that.

### Auth in Component Proxy

```tsx
const panel = Live.use(AdminPanel)

panel.$authenticated        // boolean
panel.$auth.authenticated   // boolean
panel.$auth.session         // { id, name, roles, ... } or null

if (panel.$errorCode === 'AUTH_DENIED') {
  return <p>Access denied</p>
}
```

### Auto Re-mount on Auth Change

```
1. Live.use(AdminPanel) → AUTH_DENIED (not logged in)
2. authenticate({ token: 'admin-token' })
3. AdminPanel re-mounts automatically
```

## Auth Providers

### DevAuthProvider (Used in FluxStack App)

The FluxStack app ships with a `DevAuthProvider` for development/testing. It accepts hardcoded tokens and maps them to pre-defined users with roles and permissions. Registered in `app/server/index.ts`, never with `NODE_ENV=production`; `DEV_AUTH_ENABLED=false` turns it off in development too.

**File:** `app/server/auth/DevAuthProvider.ts`

```typescript
import type { LiveAuthProvider, LiveAuthCredentials, LiveAuthContext } from '@fluxstack/live'
import { AuthenticatedContext } from '@fluxstack/live'

const DEV_USERS: Record<string, DevUser> = {
  'admin-token': {
    id: 'admin-1',
    name: 'Admin User',
    roles: ['admin', 'user'],
    permissions: ['users.read', 'users.write', 'users.delete', 'chat.read', 'chat.write', 'chat.admin'],
  },
  'user-token': {
    id: 'user-1',
    name: 'Regular User',
    roles: ['user'],
    permissions: ['chat.read', 'chat.write'],
  },
  'mod-token': {
    id: 'mod-1',
    name: 'Moderator',
    roles: ['moderator', 'user'],
    permissions: ['chat.read', 'chat.write', 'chat.moderate'],
  },
}

export class DevAuthProvider implements LiveAuthProvider {
  readonly name = 'dev'

  async authenticate(credentials: LiveAuthCredentials): Promise<LiveAuthContext | null> {
    const token = credentials.token as string
    if (!token) return null
    const user = DEV_USERS[token]
    if (!user) return null
    return new AuthenticatedContext(
      {
        id: user.id,
        name: user.name,
        roles: user.roles,
        permissions: user.permissions,
      },
      token,
    )
  }
}
```

**Registration** (`app/server/index.ts`):

```typescript
import { registerAuthProvider } from '@core/server/live'
import { DevAuthProvider, shouldEnableDevAuth } from './auth/DevAuthProvider'

if (shouldEnableDevAuth()) {
  registerAuthProvider(new DevAuthProvider())
}
```

**Client usage** (authenticate with a dev token):

```tsx
const { authenticate } = useLiveComponents()
await authenticate({ token: 'admin-token' }) // admin with all permissions
await authenticate({ token: 'user-token' }) // regular user
await authenticate({ token: 'mod-token' }) // moderator
```

> **WARNING:** DevAuthProvider is for development only. In production the only login is the one of the site, unless you register another provider.

**The `/auth` demo** (`app/client/src/live/AuthDemo.tsx`) offers these tokens only in the development build (`import.meta.env.DEV`), and shows a message when the server refuses one. In the production build it shows the login of the site in their place: the link the page passes in `siteLogin` (`pages/auth.tsx` passes `/entrar`), or the API route (`POST /api/auth/login`) in SPA mode, which has no login page. The choice comes from the build and not from the request, so the HTML is the same for every visitor and can stay in the shared page cache.

### Creating a Custom Provider

```typescript
import type { LiveAuthProvider, LiveAuthCredentials, LiveAuthContext } from '@fluxstack/live'
import { AuthenticatedContext } from '@fluxstack/live'

export class MyAuthProvider implements LiveAuthProvider {
  readonly name = 'my-auth'

  async authenticate(credentials: LiveAuthCredentials): Promise<LiveAuthContext | null> {
    const token = credentials.token as string
    if (!token) return null

    const user = await validateToken(token)
    if (!user) return null

    // Everything here goes to $auth.session
    return new AuthenticatedContext(
      {
        id: user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        plan: user.plan,
        roles: user.roles,
        permissions: user.permissions,
      },
      token,
    )
  }

  // Optional: custom action authorization (runs only for actions listed in `static actionAuth`)
  async authorizeAction(context: LiveAuthContext, componentName: string, action: string): Promise<boolean> {
    return true
  }

  // Optional: custom room authorization
  async authorizeRoom(context: LiveAuthContext, roomId: string): Promise<boolean> {
    if (roomId.startsWith('vip-') && !context.hasRole('premium')) return false
    return true
  }
}
```

### Non-User Sessions (Bots, Devices, Services)

The session is generic — not limited to users:

```typescript
// Bot provider
return new AuthenticatedContext({
  id: 'bot-1',
  type: 'bot',
  botName: 'NotifyBot',
  allowedChannels: ['general', 'alerts'],
  roles: ['bot'],
})

// Device/IoT provider
return new AuthenticatedContext({
  id: 'sensor-42',
  type: 'device',
  model: 'TempSensor-v3',
  location: { lat: -23.5, lng: -46.6 },
  roles: ['device'],
})
```

### Registering Providers

`authorizeRoom` and `authorizeAction` are read only from the **first** provider registered: register yours before `SessionLiveAuth`.

```typescript
// app/server/index.ts
import { registerAuthProvider } from '@core/server/live'
registerAuthProvider(new MyAuthProvider())
```

## Security Layers (Action Execution Order)

1. **Ownership** - Only a connection that mounted the component can call it
2. **actionAuth** - Declarative roles/permissions + custom `authorize()`, checked against the caller
3. **Blocklist** - Internal methods (destroy, setState, emit) always blocked
4. **Private methods** - `_x` or `#x` blocked
5. **publicActions** - Must be in whitelist (mandatory)
6. **Method exists** - Must exist on instance
7. **Object.prototype** - toString, valueOf blocked
8. **actionRateLimit** - Calls per window, when declared
9. **actionSchemas** - Payload validation, when declared
10. **onAction()** - Returning `false` cancels the action

In a singleton, `this.$auth` belongs to whoever mounted it first. Read the caller from the second argument of the action: `(payload, caller) => caller.auth`.

## Auth Verification Cascade

### Mount (component):

```
1. static auth.required?      → authenticated?
2. static auth.roles?         → hasAnyRole() (OR)
3. static auth.permissions?   → hasAllPermissions() (AND)
4. static auth.authorize?     → custom function
   All pass → mount allowed
```

### Action:

```
1. actionAuth[action].roles?       → hasAnyRole() (OR)
2. actionAuth[action].permissions? → hasAllPermissions() (AND)
3. actionAuth[action].authorize?   → custom function(auth, payload)
4. provider.authorizeAction?       → if provider implements
   All pass → action allowed
```

## Configuration Types

```typescript
interface LiveComponentAuth {
  required?: boolean
  roles?: string[]
  permissions?: string[]
  authorize?: (auth: LiveAuthContext) => boolean | { allowed: boolean; reason?: string } | Promise<...>
}

interface LiveActionAuth {
  roles?: string[]
  permissions?: string[]
  authorize?: (auth: LiveAuthContext, payload: unknown) => boolean | { allowed: boolean; reason?: string } | Promise<...>
}

type LiveActionAuthMap = Record<string, LiveActionAuth>
```

## Critical Rules

**ALWAYS:**

- Define `static publicActions` (MANDATORY — without it, ALL actions are denied)
- Define `static auth` for protected components
- Use `$private` for sensitive data, never `state`
- Register auth providers before server starts
- Handle `AUTH_DENIED` errors in client UI

**NEVER:**

- Store auth flags in `state` (client can modify via PROPERTY_UPDATE)
- Trust client-side auth checks alone
- Expose tokens in error messages

## Real Examples from FluxStack App

The FluxStack app includes two real auth-protected Live Components that demonstrate the patterns described above.

### LiveProtectedChat (`app/server/live/LiveProtectedChat.ts`)

Requires authentication to mount. Uses per-action auth for admin operations.

```typescript
export class LiveProtectedChat extends LiveComponent<ProtectedChatState> {
  static componentName = 'LiveProtectedChat'
  static publicActions = ['join', 'sendMessage', 'deleteMessage', 'clearMessages', 'getAuthInfo'] as const

  // Component-level: requires authentication (any authenticated user)
  static auth: LiveComponentAuth = {
    required: true,
  }

  // Action-level: deleteMessage requires 'chat.admin' permission, clearMessages requires 'admin' role
  static actionAuth: LiveActionAuthMap = {
    deleteMessage: { permissions: ['chat.admin'] },
    clearMessages: { roles: ['admin'] },
  }

  // Uses $auth in actions to identify user and check roles
  async join(payload: { room: string }) {
    const room = this.$room(ProtectedChatRoom, payload.room)
    const result = await room.join()
    if (result.rejected) throw new Error(`Could not join room: ${result.reason}`)
    // ... listens to 'messages:changed' and 'presence:changed'
    const userId = this.$auth.session?.id || this.userId || 'anonymous'
    const isAdmin = this.$auth.hasRole('admin')
    this.setState({ currentUser: userId, isAdmin, messages: room.state.messages, userCount: room.state.userCount })
    return { success: true, userId, isAdmin }
  }

  async sendMessage(payload: { text: string }) {
    // The room keeps the messages and tells every member
    const message = this.currentRoom().addMessage({
      userId: this.$auth.session?.id || this.userId || 'unknown',
      text: payload.text.trim(),
      isAdmin: this.$auth.hasRole('admin'),
    })
    return { success: true, messageId: message.id }
  }
}
```

### LiveAdminPanel (`app/server/live/LiveAdminPanel.ts`)

Requires authentication AND `admin` role to mount. Uses per-action permissions and audit trail.

```typescript
export class LiveAdminPanel extends LiveComponent<AdminPanelState> {
  static componentName = 'LiveAdminPanel'
  static publicActions = ['getAuthInfo', 'init', 'listUsers', 'addUser', 'deleteUser', 'clearAudit'] as const
  static updatableFields = [] // users and audit change only through actions

  // Component-level: requires auth + admin role
  static auth: LiveComponentAuth = {
    required: true,
    roles: ['admin'],
  }

  // Action-level: deleteUser requires 'users.delete' permission
  static actionAuth: LiveActionAuthMap = {
    deleteUser: { permissions: ['users.delete'] },
    clearAudit: { roles: ['admin'] },
  }

  // Populates state with auth info on init
  async init() {
    this.setState({
      currentUser: this.$auth.session?.id || null,
      currentRoles: this.$auth.session?.roles || [],
      isAdmin: this.$auth.hasRole('admin'),
    })
    this.addAudit('LOGIN', this.$auth.session?.id || 'unknown')
    return { success: true }
  }

  // Audit trail using $auth.session
  async deleteUser(payload: { userId: string }) {
    const user = this.state.users.find((u) => u.id === payload.userId)
    if (!user) throw new Error('User not found')
    this.setState({ users: this.state.users.filter((u) => u.id !== payload.userId) })
    this.addAudit('DELETE_USER', this.$auth.session?.id || 'unknown', user.name)
    return { success: true }
  }
}
```

### Testing Auth with DevAuthProvider

To test these components in the browser, in development (`bun run dev`):

```tsx
// 1. Authenticate as admin (has all permissions)
await authenticate({ token: 'admin-token' })
// LiveProtectedChat: mount allowed, all actions allowed
// LiveAdminPanel: mount allowed, all actions allowed

// 2. Authenticate as regular user
await authenticate({ token: 'user-token' })
// LiveProtectedChat: mount allowed, but deleteMessage/clearMessages denied
// LiveAdminPanel: mount DENIED (no 'admin' role)

// 3. Authenticate as moderator
await authenticate({ token: 'mod-token' })
// LiveProtectedChat: mount allowed, deleteMessage denied (no 'chat.admin'), clearMessages denied (no 'admin' role)
// LiveAdminPanel: mount DENIED (no 'admin' role)
```

### In production

The dev tokens are never accepted. Whoever signs in to the site with the `admin` role mounts `LiveAdminPanel` and can delete. The role comes
from `bun run cli make:admin <email>`, in a project with `--db`: see [Account e-mails](./account-emails.md).

## Related

- [Live Components](./live-components.md) - Base component documentation
- [Live Rooms](./live-rooms.md) - Room-based communication
