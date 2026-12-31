# Live Components

**Version:** @fluxstack/live 0.13.0 | **Updated:** 2026-12-27

## Quick Facts

- Server-side state management with real-time sync (SSE by default; WebSocket or HTTP long-polling)
- **Reactive state** - `this.state.count++` reaches every screen that shows it; no `setState` needed for one field
- **Lifecycle hooks** - `onMount()`, `onDestroy()`, `onConnect()`, `onDisconnect()`, and more (all optional)
- **HMR persistence** - `static persistent` + `this.$persistent` survives hot reloads
- **Singleton components** - `static singleton = true` for shared server-side instances
- **Mandatory `publicActions`** - Only whitelisted methods are callable from client (secure by default)
- **`updatableFields`** - Which state fields the client may write directly (default: none)
- **Helpful error messages** - Forgotten `publicActions` entries show exactly what to fix
- **Custom ID generator** - `LiveServerOptions.generateId` replaces default ID generation
- Automatic state persistence and re-hydration (state signed by the server)
- Room-based event system for multi-user sync (typed `LiveRoom` support)
- Type-safe client-server communication (`FluxStackWebSocket`)
- Built-in connection management and recovery
- **Client component links** - Ctrl+Click navigation via `import type`

## LiveComponent Class Structure

Server-side component extends `LiveComponent` from `@fluxstack/live` with **static defaultState**:

```typescript
// app/server/live/LiveLocalCounter.ts
import { LiveComponent } from '@core/types/types'

// Componente Cliente (Ctrl+Click para navegar)
import type { CounterDemo as _Client } from '@client/src/live/CounterDemo'

export class LiveLocalCounter extends LiveComponent<typeof LiveLocalCounter.defaultState> {
  static componentName = 'LiveLocalCounter'
  static publicActions = ['increment', 'decrement', 'reset'] as const // REQUIRED
  static updatableFields = [] as const
  static defaultState = {
    count: 0,
    clicks: 0,
  }

  // Declarar propriedades do estado (TypeScript)
  declare count: number
  declare clicks: number

  // Direct state access - auto-syncs with frontend
  async increment() {
    this.count++
    this.clicks++
    return { success: true, count: this.count }
  }

  async decrement() {
    this.count--
    this.clicks++
    return { success: true, count: this.count }
  }

  async reset() {
    this.count = 0
    this.clicks++
    return { success: true, count: 0 }
  }
}
```

### Key Patterns

1. **State lives in `this.state`** - `this.state.count++` triggers the sync. This is the form the other guides and most of the
   example components use
2. **`declare count: number`** - optional shorthand: with it, `this.count++` does the same as `this.state.count++`. It is what
   `make:live` writes and what the example above uses; pick one form per component
3. **Static `defaultState`** inside the class - no external export needed
4. **Reactive Proxy** - both forms go through the same proxy
5. **No constructor needed** - Base class handles `defaultState` merge (constructor only needed for room event subscriptions)
6. **Mandatory `publicActions`** - Components without it deny ALL remote actions (secure by default)
7. **Client link** - `import type { Demo as _Client }` enables Ctrl+Click in IDE

### With Typed Rooms (Advanced)

```typescript
// app/server/live/LiveCounter.ts
import { LiveComponent, type FluxStackWebSocket } from '@core/types/types'
import { CounterRoom } from './rooms/CounterRoom'

export class LiveCounter extends LiveComponent<typeof LiveCounter.defaultState> {
  static componentName = 'LiveCounter'
  static publicActions = ['increment', 'decrement', 'reset'] as const
  static updatableFields = [] as const
  static defaultState = {
    count: 0,
    lastUpdatedBy: null as string | null,
    connectedUsers: 0,
  }

  private roomId: string
  private unsubscribeCounter: (() => void) | null = null
  private unsubscribePresence: (() => void) | null = null

  constructor(
    initialState: Partial<typeof LiveCounter.defaultState> = {},
    ws: FluxStackWebSocket,
    options?: { room?: string; userId?: string },
  ) {
    super(initialState, ws, options)

    this.roomId = options?.room ?? 'default'
    const room = this.$room(CounterRoom, this.roomId)
    room.join().catch((error: unknown) => console.error('failed to join room:', error))

    // Load authoritative room state for new joiners.
    this.setState({
      count: room.state.count,
      lastUpdatedBy: room.state.lastUpdatedBy,
      connectedUsers: room.state.onlineCount,
    })

    this.unsubscribeCounter = room.on('counter:updated', (data) => {
      this.setState({
        count: data.count,
        lastUpdatedBy: data.updatedBy,
      })
    })

    this.unsubscribePresence = room.on('presence:changed', (data) => {
      this.setState({ connectedUsers: data.onlineCount })
    })
  }

  async increment() {
    const room = this.$room(CounterRoom, this.roomId)
    const count = room.increment(this.userId || 'anonymous')
    return { success: true, count }
  }

  async decrement() {
    const room = this.$room(CounterRoom, this.roomId)
    const count = room.decrement(this.userId || 'anonymous')
    return { success: true, count }
  }

  async reset() {
    const room = this.$room(CounterRoom, this.roomId)
    const count = room.reset(this.userId || 'anonymous')
    return { success: true, count }
  }

  protected onDestroy() {
    this.unsubscribeCounter?.()
    this.unsubscribePresence?.()
  }
}
```

Presence must be tracked by authoritative room state, not by incrementing each component instance's local `connectedUsers`. A new tab creates a new component instance with local state starting at `0`, so local arithmetic can publish the wrong count. Put membership accounting in the `LiveRoom` lifecycle:

```typescript
// app/server/live/rooms/CounterRoom.ts
import { LiveRoom } from '@fluxstack/live'

interface CounterState {
  count: number
  lastUpdatedBy: string | null
  onlineCount: number
}

interface CounterEvents {
  'counter:updated': { count: number; updatedBy: string }
  'presence:changed': { onlineCount: number }
}

export class CounterRoom extends LiveRoom<CounterState, Record<string, never>, CounterEvents> {
  static roomName = 'counter'
  static defaultState: CounterState = { count: 0, lastUpdatedBy: null, onlineCount: 0 }
  static defaultMeta = {}

  onJoin() {
    const onlineCount = this.state.onlineCount + 1
    this.setState({ onlineCount })
    this.emit('presence:changed', { onlineCount })
  }

  onLeave() {
    const onlineCount = Math.max(0, this.state.onlineCount - 1)
    this.setState({ onlineCount })
    this.emit('presence:changed', { onlineCount })
  }

  increment(username: string) {
    const count = this.state.count + 1
    this.setState({ count, lastUpdatedBy: username })
    this.emit('counter:updated', { count, updatedBy: username })
    return count
  }

  // decrement() and reset() follow the same shape
}
```

## Lifecycle Hooks

The `@fluxstack/live` framework provides a full lifecycle hook system. All hooks are **optional** -- override only what you need. The example components in `app/server/live/` do not use all of them, but they are all available in the framework API.

```typescript
export class MyComponent extends LiveComponent<typeof MyComponent.defaultState> {
  static componentName = 'MyComponent'
  static publicActions = ['doWork'] as const
  static updatableFields = [] as const
  static defaultState = { users: [] as string[], ready: false, currentRoom: '' }

  private _pollTimer?: NodeJS.Timeout

  // 1. Called when the component is created on a connection (before onMount)
  protected onConnect() {
    console.log('Component connected')
  }

  // 2. Called AFTER component is fully mounted (rooms, auth, injections ready)
  // Can be async!
  protected async onMount() {
    await this.$room('main').join()
    const data = await fetchInitialData(this.$auth.session?.id)
    this.state.ready = true
    this._pollTimer = setInterval(() => this.poll(), 5000)
  }

  // Called after state is restored from localStorage (rehydration)
  protected onRehydrate(previousState: typeof MyComponent.defaultState) {
    if (!previousState.ready) {
      this.state.ready = false // Re-validate stale state
    }
  }

  // Called after any state mutation (proxy or setState)
  protected onStateChange(changes: Partial<typeof MyComponent.defaultState>) {
    if ('users' in changes) {
      console.log(`User count: ${this.state.users.length}`)
    }
  }

  // Called when joining a room
  protected onRoomJoin(roomId: string) {
    this.state.currentRoom = roomId
  }

  // Called when leaving a room
  protected onRoomLeave(roomId: string) {
    if (this.state.currentRoom === roomId) this.state.currentRoom = ''
  }

  // Called before each action -- return false to cancel
  protected onAction(action: string, payload: unknown) {
    console.log(`[${this.id}] ${action}`, payload)
    // return false  // would cancel the action
  }

  // Called when a new client joins a singleton component
  protected onClientJoin(connectionId: string, connectionCount: number) {
    console.log(`Client ${connectionId} joined, total: ${connectionCount}`)
  }

  // Called when a client leaves a singleton component
  protected onClientLeave(connectionId: string, connectionCount: number) {
    console.log(`Client ${connectionId} left, total: ${connectionCount}`)
  }

  // Called when the connection drops (NOT on intentional unmount)
  protected onDisconnect() {
    console.log('Connection lost -- saving recovery data')
  }

  // Called BEFORE internal cleanup (sync only)
  protected onDestroy() {
    clearInterval(this._pollTimer)
  }

  async doWork() {
    /* ... */
  }
  private poll() {
    /* ... */
  }
}
```

> **Note:** The example components in `app/server/live/` are intentionally simple and do not use most lifecycle hooks. This does not mean the hooks are unavailable -- they are all part of the `@fluxstack/live` framework API and can be used in any LiveComponent subclass.

### Lifecycle Order

```
Component mounts
  -> onConnect()
       -> onMount()          <- async, rooms/auth ready
            -> [component active]
                 |-> onAction(action, payload)  <- before each action (return false to cancel)
                 |-> onStateChange(changes)     <- after each state mutation
                 |-> onRoomJoin(roomId)         <- when joining a room
                 |-> onRoomLeave(roomId)        <- when leaving a room
                 |-> onClientJoin(connId, count) <- singleton: new client joined
                 -> onClientLeave(connId, count) <- singleton: client left

Connection drops:
  -> onDisconnect()          <- only on unexpected disconnect
       -> onDestroy()        <- sync, before internal cleanup

Rehydration (reconnect with saved state):
  -> onConnect()
       -> onRehydrate(previousState)
            -> onMount()
```

### Rules

| Hook                           | Async?  | When                                               |
| ------------------------------ | ------- | -------------------------------------------------- |
| `onConnect()`                  | No      | Component created on the connection, before mount  |
| `onMount()`                    | **Yes** | After all setup (rooms, auth, DI)                  |
| `onRehydrate(prevState)`       | No      | After state restored from localStorage             |
| `onAuthChange()`               | Yes     | Login or logout on this connection (new `$auth`)   |
| `onStateChange(changes)`       | No      | After every state mutation                         |
| `onRoomJoin(roomId)`           | No      | After `$room.join()`                               |
| `onRoomLeave(roomId)`          | No      | After `$room.leave()`                              |
| `onAction(action, payload)`    | **Yes** | Before action execution (return `false` to cancel) |
| `onClientJoin(connId, count)`  | No      | Singleton: new client connected                    |
| `onClientLeave(connId, count)` | No      | Singleton: client disconnected                     |
| `onDisconnect()`               | No      | Connection lost (NOT intentional unmount)          |
| `onDestroy()`                  | No      | Before internal cleanup                            |

- All hooks are optional -- override only what you need
- Hook errors are caught and logged. An error in `onMount()` also reaches the client in `$error`, and an error in `onAction()` stops the action
- Room setup (`this.$room(...).join()`, `room.on(...)`, or legacy `this.onRoomEvent()`) works in the constructor or in `onMount()`
- All hooks are in BLOCKED_ACTIONS -- clients cannot call them remotely

## Custom ID Generator

The `LiveServer` accepts a `generateId` option that replaces the default ID generation for component IDs, connection IDs, and cluster singleton IDs:

```typescript
import { LiveServer } from '@fluxstack/live'
import { nanoid } from 'nanoid'

const server = new LiveServer({
  transport: elysiaAdapter,
  generateId: () => nanoid(), // Custom ID generator
})
```

When provided, the custom generator is used via the `LiveComponentContext` -- every `LiveComponent` instance calls it during construction. If not provided, the framework uses its built-in `generateId()` (crypto-based).

## HMR Persistence

Data in `static persistent` survives Hot Module Replacement reloads via `globalThis`:

```typescript
export class LiveMigration extends LiveComponent<typeof LiveMigration.defaultState> {
  static componentName = 'LiveMigration'
  static publicActions = ['runMigration'] as const
  static updatableFields = [] as const
  static defaultState = { status: 'idle', lastResult: '' }

  // Define shape and defaults for persistent data
  static persistent = {
    cache: {} as Record<string, string>,
    runCount: 0,
  }

  protected onMount() {
    // $persistent is Record<string, unknown>: narrow before using
    const runCount = Number(this.$persistent.runCount ?? 0) + 1
    this.$persistent.runCount = runCount
    console.log(`Mount #${runCount}`) // Survives HMR!
  }

  async runMigration(payload: { key: string }) {
    // Check HMR-safe cache
    const cache = this.$persistent.cache as Record<string, string>
    const cached = cache[payload.key]
    if (cached) {
      return { cached: true, result: cached }
    }

    const result = await expensiveComputation(payload.key)
    cache[payload.key] = result
    this.state.lastResult = result
    return { cached: false, result }
  }
}
```

**Key facts:**

- `this.$persistent` reads from `globalThis.__fluxstack_persistent_{ComponentName}`
- Each component class has its own namespace
- Defaults come from `static persistent` -- initialized once, then persisted
- Not sent to client -- server-only
- `$persistent` is in BLOCKED_ACTIONS (can't be called from client)

## Singleton Components

When `static singleton = true`, only ONE server-side instance exists. All clients share the same state. This is a real feature of `@fluxstack/live` with cluster support via Redis.

```typescript
export class LiveDashboard extends LiveComponent<typeof LiveDashboard.defaultState> {
  static componentName = 'LiveDashboard'
  static singleton = true // All clients share this instance
  static publicActions = ['refresh', 'addAlert'] as const
  static updatableFields = [] as const
  static defaultState = {
    visitors: 0,
    alerts: [] as string[],
    lastRefresh: '',
  }

  protected async onMount() {
    this.state.visitors++
    this.state.lastRefresh = new Date().toISOString()
  }

  // Singleton-specific hooks (optional)
  protected onClientJoin(connectionId: string, connectionCount: number) {
    this.state.visitors = connectionCount
  }

  protected onClientLeave(connectionId: string, connectionCount: number) {
    this.state.visitors = connectionCount
  }

  async refresh() {
    const data = await fetchDashboardData()
    this.setState(data) // Broadcasts to ALL connected clients
    return { success: true }
  }

  async addAlert(payload: { message: string }) {
    this.state.alerts = [...this.state.alerts, payload.message]
    // All clients see the new alert instantly
    return { success: true }
  }
}
```

**How it works:**

- First client to mount creates the singleton instance
- Subsequent clients join the existing instance and receive current state
- `emit` / `setState` / `this.state.x = y` broadcast to ALL connected WebSockets
- When a client disconnects, it's removed from the singleton's connections
- When the LAST client disconnects, the singleton is destroyed
- `this.$auth` belongs to whoever mounted the singleton first. To know who called an action, read its second argument: `async refresh(payload: unknown, caller: { connectionId?: string; auth: LiveAuthContext })`. `static actionAuth` already checks the caller
- Connection counts per singleton come from `getStats()` on the component registry, also served by `GET /api/live/stats` (open in development; needs `LIVE_API_TOKEN` in production)
- Cluster support: coordinated across server instances via `IClusterAdapter` (Redis)

**Use cases:** Shared dashboards, global migration state, admin panels, live counters

## State Management

### Reactive State Proxy (How It Works)

State mutations auto-sync with the frontend via two layers:

**Layer 1 -- Proxy** (`this.state`): A `Proxy` wraps the internal state object. Any `set` on `this.state` compares old vs new value and, if changed, emits `STATE_DELTA` to the client automatically.

**Layer 2 -- Direct Accessors** (`this.count`): On construction, `createDirectStateAccessors()` defines a getter/setter via `Object.defineProperty` for each key in `defaultState`. The setter delegates to the proxy, so it also triggers `STATE_DELTA`.

```
this.count++              -> accessor setter -> proxy set -> STATE_DELTA
this.state.count++        -> proxy set -> STATE_DELTA
this.setState({count: 1}) -> Object.assign + single STATE_DELTA (batch)
```

### Direct State Access

State properties are accessible directly on `this`:

```typescript
// Declare properties for TypeScript
declare count: number
declare message: string

// Direct access - auto-syncs via proxy!
this.count++
this.message = 'Hello'

// Also works - same proxy underneath
this.state.count++
```

> **Performance note:** Each direct assignment emits one `STATE_DELTA`. For multiple properties at once, use `setState` (single emit).

### setState (Batch Updates)

Use `setState` for multiple properties at once (single emit):

```typescript
// Batch update - one STATE_DELTA event
this.setState({
  count: newCount,
  lastUpdatedBy: userId,
  updatedAt: new Date().toISOString(),
})

// Function updater (access previous state)
this.setState((prev) => ({
  count: prev.count + 1,
  lastUpdatedBy: userId,
}))
```

> `setState` writes directly to `_state` (bypasses proxy) and emits a single `STATE_DELTA` with all changed keys. More efficient than N individual assignments.

### Lists: give each item an `id`

A list at the top level of the state whose items are objects with a unique `id` (string or number)
travels as operations: only the item that was added, changed or removed goes to the browser.
Nothing to call: keep reassigning the list.

```typescript
static defaultState = { messages: [] as { id: number; text: string }[] }

this.state.messages = [...this.state.messages, message]            // sends the new message only
this.state.messages = this.state.messages.slice(-100)              // sends the ids that left
this.state.messages = this.state.messages.map((m) => (m.id === id ? { ...m, text } : m)) // sends that item
```

With 1,000 messages, adding one costs about 200 bytes instead of 94 KB. In the browser, items that
did not change stay the same objects, so `React.memo` rows do not render again.

The whole list goes, as before, when an item has no `id` (or ids repeat), when more than half of the
list changed, for a list inside an object (`state.board.cards`), for room state, and for the first
change of each list after the component mounts.

### updatableFields (Client Writes)

Besides calling actions, a client can write state fields directly (`$field`, `$set`, `initialState` in `Live.use`). Only the fields in `static updatableFields` are accepted. A component without the list accepts none:

```typescript
static updatableFields = ['draft'] as const // only `draft`
static updatableFields = []                 // nothing: state changes only through actions
static mountFields = ['username']           // only in `initialState`, when the component mounts
static updatableFields = '*'                // every key of `defaultState` (the default before 1.26.0)
```

A refused write answers `PROPERTY_REJECTED`, and in development the terminal and the page show the
component, the field and the line to write. When the server starts in development, it lists the
components with state and no `updatableFields`, so you can review them all at once; declaring the
list, even empty, takes the component out of that notice.

Fields starting with `$` are always refused.

The list is all `$field` and `$set` need: nothing goes in `publicActions`. They call the inherited `setValue`, so `onAction`,
`actionRateLimit` and `actionSchemas` see it. A `setValue` written in your class is a regular action: list it in `publicActions`,
and check the field yourself.

### $private -- Server-Only State

`$private` is a key-value store that lives **exclusively on the server**. It is NEVER synchronized with the client -- no `STATE_UPDATE`, no `STATE_DELTA`, not included in `getSerializableState()`.

Use it for sensitive data like tokens, API keys, internal IDs, or any server-side bookkeeping:

```typescript
export class Chat extends LiveComponent<typeof Chat.defaultState> {
  static componentName = 'Chat'
  static publicActions = ['connect', 'sendMessage'] as const
  static updatableFields = [] as const
  static defaultState = { messages: [] as string[] }

  async connect(payload: { token: string }) {
    // Stays on server -- never sent to client
    this.$private.token = payload.token
    this.$private.apiKey = await getApiKey()

    // Only UI data goes to state (synced with client)
    this.state.messages = await fetchMessages(this.$private.token)
    return { success: true }
  }

  async sendMessage(payload: { text: string }) {
    // Use $private data for server-side logic
    await postToAPI(this.$private.apiKey, payload.text)
    this.state.messages = [...this.state.messages, payload.text]
    return { success: true }
  }
}
```

#### Typed $private (optional)

Pass a second generic to get full autocomplete and type checking:

```typescript
interface ChatPrivate {
  token: string
  apiKey: string
  retryCount: number
}

export class Chat extends LiveComponent<typeof Chat.defaultState, ChatPrivate> {
  static componentName = 'Chat'
  static publicActions = ['connect'] as const
  static updatableFields = [] as const
  static defaultState = { messages: [] as string[] }

  async connect(payload: { token: string }) {
    this.$private.token = payload.token // autocomplete
    this.$private.retryCount = 0 // must be number
    // this.$private.tokkken = 'x'          // TypeScript error (typo)
  }
}
```

The second generic defaults to `Record<string, unknown>` (every value is `unknown` until narrowed), so existing components work without changes.

**Key facts:**

- Starts as an empty `{}` -- no static default needed
- Mutations do NOT trigger any WebSocket messages
- Cleared automatically when the component is destroyed
- Lost on rehydration (re-populate in your action handlers)
- Blocked from remote access (`$private` and `_privateState` are in BLOCKED_ACTIONS)
- Optional `TPrivate` generic for full type safety

### getSerializableState

Get current state for serialization (does NOT include `$private`):

```typescript
const currentState = this.getSerializableState()
```

### State Persistence

State is automatically signed and persisted on client. On reconnection, state is re-hydrated:

```typescript
// Automatic - no code needed
// Client stores signed state in localStorage
// On reconnect, sends signed state to server
// Server validates signature and restores component
```

Each saved state belongs to one component + room + user + initial state, so
`<Item id=1>` never restores `<Item id=2>`. If the initial state changes on every
load (random value, date), nothing would be restored: pass `persistKey: 'my-key'`.
A state saved while logged in is only restored for the same user.

**Turning it off: `persistState: false`.** `Live.use(Checkout, { persistState: false })` writes nothing to `localStorage` and
restores nothing from it: after a reload the component starts from `defaultState` and `onMount()`. Use it when the state must not
outlive the visit (personal data typed on a shared computer) or when `onMount()` loads everything from the database anyway.
The default is `true`.

**Rooms are not restored.** A rehydrated component is a new instance and is not a
member of any room. Joins made in the constructor or in `onMount()` run again; rooms
the user picked later must be joined again in `onRehydrate()` (see `LiveRoomChat`).

## Room Events System

For shared state between people (chat, presence, a shared counter), write a typed room: [Typed Rooms](#typed-rooms-room) below and
[Live Rooms](./live-rooms.md). It is what the example components use. `onRoomEvent` and `emitRoomEvent` are the older, untyped
form, kept for simple events between components mounted with the same `room` option.

### Subscribe to Room Events

```typescript
constructor(initialState, ws, options) {
  super(initialState, ws, options)
  
  // Listen for room events
  this.onRoomEvent<{ count: number }>('COUNT_CHANGED', (data) => {
    this.setState({ count: data.count })
  })
  
  this.onRoomEvent<{ message: string }>('MESSAGE_SENT', (data) => {
    // Handle message
  })
}
```

### Emit Room Events

```typescript
// Emit event to all room members
this.emitRoomEvent('MESSAGE_SENT', {
  message: 'Hello',
  userId: this.userId,
})

// Emit event AND update local state
this.emitRoomEventWithState(
  'COUNT_CHANGED',
  { count: newCount }, // Event data
  { count: newCount }, // State update
)
```

### Typed Rooms ($room)

Components can use typed `LiveRoom` classes for structured room interactions:

```typescript
import { LiveComponent, type FluxStackWebSocket } from '@core/types/types'
import { CounterRoom } from './rooms/CounterRoom'

export class LiveSharedCounter extends LiveComponent<typeof LiveSharedCounter.defaultState> {
  static componentName = 'LiveSharedCounter'
  static publicActions = ['increment', 'decrement', 'reset'] as const
  static updatableFields = [] as const
  static mountFields = ['username'] as const // sent once, in `initialState`
  static defaultState = {
    username: '',
    count: 0,
    lastUpdatedBy: null as string | null,
    onlineCount: 0,
  }

  private counterUnsub: (() => void) | null = null
  private presenceUnsub: (() => void) | null = null

  constructor(
    initialState: Partial<typeof LiveSharedCounter.defaultState> = {},
    ws: FluxStackWebSocket,
    options?: { room?: string; userId?: string },
  ) {
    super(initialState, ws, options)

    const room = this.$room(CounterRoom, 'global')
    room.join().catch((error: unknown) => console.error('failed to join room:', error))

    // Load current state from room
    this.setState({
      count: room.state.count,
      lastUpdatedBy: room.state.lastUpdatedBy,
      onlineCount: room.state.onlineCount,
    })

    // Listen for updates from other users
    this.counterUnsub = room.on('counter:updated', (data) => {
      this.setState({ count: data.count, lastUpdatedBy: data.updatedBy })
    })

    this.presenceUnsub = room.on('presence:changed', (data) => {
      this.setState({ onlineCount: data.onlineCount })
    })
  }

  async increment() {
    const room = this.$room(CounterRoom, 'global')
    const count = room.increment(this.state.username || 'Anonymous')
    return { success: true, count }
  }

  protected onDestroy() {
    this.counterUnsub?.()
    this.presenceUnsub?.()
  }
}
```

**$room API:**

- `this.$room(RoomClass, instanceId)` -- typed room handle with custom methods
- `this.$room('roomId')` -- untyped room handle (legacy)
- `this.$rooms` -- list of room IDs this component participates in

## Actions

Actions are methods callable from the client. **Only methods listed in `publicActions` can be called remotely.** Components without `publicActions` deny ALL remote actions.

```typescript
// Server-side
export class LiveForm extends LiveComponent<typeof LiveForm.defaultState> {
  static publicActions = ['submit', 'validate', 'reset'] as const

  static updatableFields = ['name', 'email', 'message'] as const // what $field may write
  static defaultState = {
    name: '',
    email: '',
    message: '',
    submitted: false,
    submittedAt: null as string | null,
  }

  async submit() {
    const { name, email, message } = this.state

    if (!name || !email) {
      throw new Error('Nome e email sao obrigatorios')
    }

    this.setState({
      submitted: true,
      submittedAt: new Date().toISOString(),
    })

    return {
      success: true,
      data: { name, email, message },
      submittedAt: this.state.submittedAt,
    }
  }

  async validate() {
    const errors: Record<string, string> = {}

    if (!this.state.name) errors.name = 'Nome e obrigatorio'
    if (!this.state.email) errors.email = 'Email e obrigatorio'
    else if (!this.state.email.includes('@')) errors.email = 'Email invalido'

    return { valid: Object.keys(errors).length === 0, errors }
  }
}
```

### Action Security Features (framework)

The `@fluxstack/live` framework provides additional action security features:

- **Zod validation** -- `static actionSchemas` for automatic payload validation before action execution
- **Rate limiting** -- `static actionRateLimit` to prevent clients from spamming actions
- **Per-action auth** -- `static actionAuth` with roles/permissions per action

```typescript
static actionSchemas = {
  sendMessage: z.object({ text: z.string().max(500) }),
}

static actionRateLimit = { maxCalls: 10, windowMs: 1000, perAction: true }
```

## Authentication

Components can require authentication and define per-action permissions:

```typescript
export class LiveAdminPanel extends LiveComponent<AdminPanelState> {
  static componentName = 'LiveAdminPanel'
  static publicActions = ['getAuthInfo', 'init', 'listUsers', 'addUser', 'deleteUser', 'clearAudit'] as const
  static updatableFields = [] // state changes only through actions

  // Component-level: requires auth + admin role
  static auth: LiveComponentAuth = {
    required: true,
    roles: ['admin'],
  }

  // Per-action: granular permissions
  static actionAuth: LiveActionAuthMap = {
    deleteUser: { permissions: ['users.delete'] },
    clearAudit: { roles: ['admin'] },
  }

  async getAuthInfo() {
    return {
      authenticated: this.$auth.authenticated,
      userId: this.$auth.session?.id,
      roles: this.$auth.session?.roles || [],
      isAdmin: this.$auth.hasRole('admin'),
    }
  }
}
```

**Auth levels:**

- `this.state` -- client reads, and writes the fields in `static updatableFields`
- `this.$private` -- client NEVER sees (server-only)
- `this.$auth` -- set by framework, immutable (read-only)

## Client-Side Integration

### Provider Setup

In a page, wrap the components with `<LivePage>`: it adds the provider, and the pages share one connection:

```tsx
// app/client/src/pages/counter.tsx
import { LivePage } from '../framework/LivePage'
import { CounterDemo } from '../live/CounterDemo'

export const title = 'Counters'

export default function CounterPage() {
  return (
    <LivePage title="Counters">
      <CounterDemo />
    </LivePage>
  )
}
```

The HTML already carries the initial state; use `<LivePage ssr={false}>` for a component that cannot render on the server. In SPA mode (`RSC_ENABLED=false`) `app/client/src/App.tsx` wraps the app with `<LiveComponentsProvider transport={LIVE_TRANSPORT}>`.

The transport comes from `VITE_LIVE_TRANSPORT`: `sse` (default, falls back to HTTP), `websocket` (lowest latency, falls back to SSE and HTTP), `http` or `auto` (same as `websocket`).

**Many tabs.** Over HTTP/1.1 a browser opens at most 6 connections to a site, all tabs together, and
each tab on SSE holds one. The client handles it: the first 4 tabs keep SSE and the others connect by
WebSocket, so `bun run dev` and a server with no proxy work with any number of tabs. In production
put HTTP/2 in the proxy: there is no such limit and every tab stays on SSE.

### The First HTML With the Current Value

The HTML is rendered with the state the component starts with, and the current value arrives when the
browser connects: the visitor sees `Coffee: 0` and then `Coffee: 3`, and a crawler only sees the `0`.
Two ways to put the current value in the first HTML.

**1. The value is in your database: read it in the page.** This is the usual case, and it works for
any component. The page reads the data, cached by tag, and hands it over as `initialState`:

```tsx
// pages/poll.tsx
const getVotes = cached(() => db.votes.count(), { key: 'votes', tags: ['votes'] })

export default async function PollPage() {
  return <LivePage title="Coffee or tea?"><Poll initial={await getVotes()} /></LivePage>
}

// live/Poll.tsx
'use client'
export function Poll({ initial }: { initial: typeof LivePoll.defaultState }) {
  const poll = Live.use(LivePoll, { initialState: initial })
  ...
}
```

Call `revalidateTag('votes')` where the vote is saved; the component's `onMount` reads the same data.

The value comes back from the browser when the component mounts, and the server only takes it for fields the class lists:
`static mountFields = ['coffee', 'tea'] as const`. Without the list it is ignored (a warning in the dev terminal says so) and the
screen jumps from the value in the HTML back to `defaultState`.

**2. The value only exists in memory, in a `singleton`: `liveState`.**

```tsx
// pages/poll.tsx
import { liveState } from '@server/page'

export default async function PollPage() {
  return <LivePage title="Coffee or tea?"><Poll initial={await liveState(LivePoll)} /></LivePage>
}
```

`liveState` reads the state of the singleton on the server. A page that calls it stays in the page
cache for at most 1 second (`s-maxage=1` at the CDN), so many visits at once still cost one render, and
a visitor who gets a copy up to 1 second old is corrected on connecting, with no hydration error.

- Only for a `singleton` that any visitor can mount. It throws for a common component (its state
  belongs to one connection) and for one that asks for login (the HTML is the same for everyone).
  `$private` never goes.
- **It only has something to read while someone is connected.** The singleton is destroyed when the
  last connection leaves, and `liveState` then returns `defaultState`. A crawler usually arrives with
  nobody connected: if the value matters to it, use the first way.
- In the build there is no Live server: a page generated then carries `defaultState`.
- Not covered: room state, and components with login on a `cache = false` page.

### Using Components

```tsx
// app/client/src/live/CounterDemo.tsx
'use client'
import { Live } from '@/core/client'
import { LiveCounter } from '@server/live/LiveCounter'

export function CounterDemo() {
  // Mount component with options
  const counter = Live.use(LiveCounter, { room: 'global-counter' })

  // Access state
  const count = counter.$state.count

  // Check connection status
  const isConnected = counter.$connected

  // Connected and mounted: an action called before this fails
  const isReady = counter.$ready

  // Call actions
  const handleIncrement = async () => {
    await counter.increment()
  }

  return (
    <div>
      <p>Count: {count}</p>
      <p>Status: {isConnected ? 'Connected' : 'Disconnected'}</p>
      <button onClick={handleIncrement} disabled={!isReady}>
        Increment
      </button>
    </div>
  )
}
```

### Optimistic Updates

To show the result of a click before the server answers, use React's `useOptimistic` over
`Live.use`. Nothing else is needed: React drops the guess when the action ends, so an action the
server refuses rolls back by itself.

```tsx
import { startTransition, useOptimistic } from 'react'

const poll = Live.use(LivePoll)
// The guess is the value the screen should show, not "add one to whatever arrives".
const [coffee, show] = useOptimistic(poll.$state.coffee, (_: number, next: number) => next)

<button
  onClick={() =>
    startTransition(async () => {
      show(poll.$state.coffee + 1)
      await poll.voteCoffee().catch(() => {}) // refused: the screen goes back; report it with onError or $error
    })
  }
>
  Coffee: {coffee}
</button>
```

What the screen shows, in order, with a slow action:

| Case | Screen |
| --- | --- |
| accepted | 0, 1 |
| refused by the server | 0, 1, 0 |
| someone else adds 10 meanwhile | 0, 1, 11 |

- **The action must change the state before it returns.** If it only writes to the database and the
  state is refreshed later, the screen goes back to the old value in between.
- While the action runs the screen shows the guess, not what other people did in that instant; it
  catches up when the action ends.
- A guess that adds (`(n: number) => n + 1`) also works, but shows one extra value (`0, 1, 2, 1`)
  when the state change arrives just before the action's answer.
- In the framework repository, `tests/unit/app/live-optimistic.test.ts` keeps this recipe working.

In Vue, keep the guess in a local `ref` and clear it when the action ends:

```ts
const poll = useLive('LivePoll', { coffee: 0 })
const guess = ref<number | null>(null)
const coffee = computed(() => guess.value ?? poll.state.coffee)

async function vote() {
  guess.value = poll.state.coffee + 1
  try {
    await poll.call('voteCoffee')
  } finally {
    guess.value = null
  }
}
```

### Field Binding

For form components, use `$field` helper:

```typescript
const form = Live.use(LiveForm)

// Sync on blur
<input {...form.$field('name', { syncOn: 'blur' })} />

// Sync on change with debounce
<input {...form.$field('email', { syncOn: 'change', debounce: 500 })} />

// Manual sync: also sends `syncOn: 'manual'` fields
try {
  await form.$sync()
  await form.submit()
} catch (error) {
  // refused field, refused action or component not mounted
}
```

- Pending fields (debounced or already blurred) are sent before any action, and when the component unmounts or its `room` changes. No `$sync()` needed for those.
- `$sync()` rejects with a `LiveError` if the server refuses a value or nothing is mounted. Always handle it.
- A value in flight when the connection drops stays on screen and is resent after reconnecting. Last write wins, even over someone else's newer value.
- The server may correct the value (trim, mask): the input shows the corrected one.

### Client API

```typescript
// State access
counter.$state.count

// Connected and mounted: enable buttons with it
counter.$ready

// Only the connection. An action called before the mount fails
counter.$connected

// 'connecting' | 'disconnected' | 'reconnecting' | 'loading' | 'mounting' | 'synced' | 'error'
counter.$status

// Last failure: text and code
counter.$error
counter.$errorCode

// Call action
await counter.increment()

// Field binding (forms)
form.$field('fieldName', options)

// Manual sync
await form.$sync()
```

Also there: `$call(name, payload)` and `$fire(name, payload)` call an action by name (`$fire` does not wait), and `$mount()`/`$unmount()` give
manual control. `Live.use()` takes `room`, `initialState`, `persistState`, `persistKey`, `autoMount`, `onMount`, `onError` and `onStateChange`.
`<Live.Boundary live={counter} loading={...} error={...} offline={...}>` shows its children only when the component is ready, and
`<Live.Status live={counter} />` is a small connection badge. Details:
[live-react](https://github.com/FluxStackCore/fluxstack-live/tree/main/packages/react#readme).

## Component Registry

Components are auto-discovered from `app/server/live/`:

```typescript
// core/server/live/auto-generated-components.ts (generated on dev start and on build; not in git)
import { LiveAdminPanel } from '@app/server/live/LiveAdminPanel'
import { LiveCounter } from '@app/server/live/LiveCounter'
import { LiveForm } from '@app/server/live/LiveForm'
// ... etc

export const liveComponentClasses = [
  LiveAdminPanel,
  LiveCounter,
  LiveForm,
  // ...
]
```

The `live-components` plugin (`core/server/live/websocket-plugin.ts`) writes this file and passes it to `LiveServer`. In development it also scans the folder (`componentsPath`); in production only this list is used.

## Connection Handling

### Automatic Reconnection

Client automatically reconnects on disconnect:

```tsx
<LiveComponentsProvider
  reconnectInterval={1000}  // First retry after 1 s; doubles up to 16 s, with no attempt limit
  autoConnect={true}
>
```

### State Re-hydration

On reconnect, components restore previous state:

1. Client stores signed state in localStorage
2. On reconnect, sends signed state to server
3. Server validates signature (HMAC-SHA256), age and owner
4. Component re-hydrated with previous state
5. State expires after 30 minutes (`maxStateAge` in `stateSignature`); the server signs it again while it changes

No manual code needed - automatic. Set `LIVE_STATE_SECRET`: without it the server uses a random key, and no state survives a restart.

#### `stateVersion`: when a deploy changes what a field holds

With `LIVE_STATE_SECRET` set, the state survives a deploy: the open tab resumes it, and so does a
reloaded page for up to one hour, because the browser keeps the signed state. If the new code expects
another type in a field (a string that became an array), every action fails
(`this.state.items.filter is not a function`) and **reloading does not fix it**. Raise the number in
the same deploy that changes the field:

```typescript
export class Cart extends LiveComponent<typeof Cart.defaultState> {
  static componentName = 'Cart'
  static stateVersion = 2 // raise it when a field changes type or meaning
  static updatableFields = [] as const
  static defaultState = { items: [] as string[] }
}
```

A state signed with another version is refused and the component mounts again from `defaultState`;
a singleton restarted with another version starts from `defaultState` too. Adding a field with a
default value needs no new version. Declaring `stateVersion` for the first time drops the states that
are open, once. An open tab keeps the old JavaScript until it is reloaded: after reconnecting it offers to
reload, but a screen that cannot read the new shape breaks until then. To avoid it, add a field with another
name instead of changing the type of one
([Deploy](./deploy.md#o-estado-de-um-live-component-mudou-de-formato)). State that has to survive a change of shape belongs in the database.

## Multi-User Synchronization

Dado que muda por `revalidateTag` (uma rota ou Server Action gravou): o componente ouve a tag com `onRevalidate`,
de `@server/cache`, e busca de novo. Ver [Cache](./page-cache.md#ouvir-a-invalidação-no-servidor-onrevalidate).

### Room-Based Sync

All components in same room receive events:

```typescript
// User A increments
await counter.increment()
// Calls CounterRoom.increment(), which updates room state and emits counter:updated

// User B's component receives event
const unsub = room.on('counter:updated', (data) => {
  this.setState({ count: data.count, lastUpdatedBy: data.updatedBy })
})
// User B sees updated count
```

### User Tracking

To show who is there, or how many people, use the presence of the room: [`static presence = true`](./live-rooms.md#presence-who-is-in-the-room). It counts people, not tabs, and does not blink when a connection drops for a moment.

To count connected components, tabs included, keep the number in the room:

```typescript
// In the typed room class, not in each component instance.
onJoin() {
  const onlineCount = this.state.onlineCount + 1
  this.setState({ onlineCount })
  this.emit('presence:changed', { onlineCount })
}

onLeave() {
  const onlineCount = Math.max(0, this.state.onlineCount - 1)
  this.setState({ onlineCount })
  this.emit('presence:changed', { onlineCount })
}

// In the component constructor.
const room = this.$room(CounterRoom, options?.room ?? 'default')
room.join().catch((error: unknown) => console.error('failed to join room:', error))
this.setState({ connectedUsers: room.state.onlineCount })

const unsub = room.on('presence:changed', (data) => {
  this.setState({ connectedUsers: data.onlineCount })
})
```

### Broadcast Between Components

`broadcast()` sends a typed event to the other components mounted with the same `room` option (without a `room`, nothing is sent). The third generic of `LiveComponent` declares the events, and the client reads them with `$onBroadcast`:

```typescript
// Server
import { LiveComponent } from '@core/types/types'

export class LiveNotes extends LiveComponent<{ count: number }, {}, { message: { text: string } }> {
  static componentName = 'LiveNotes'
  static publicActions = ['send'] as const
  static updatableFields = [] as const
  static defaultState = { count: 0 }

  send(payload: { text: string }) {
    this.state.count++
    this.broadcast('message', { text: payload.text }) // typed: 'message' + { text }
  }
}
```

```tsx
// Client: app/client/src/live/Notes.tsx
'use client'
import { Live } from '@/core/client'
import { LiveNotes } from '@server/live/LiveNotes'

export function Notes() {
  const notes = Live.use(LiveNotes, { room: 'notes' })
  notes.$onBroadcast((event) => {
    console.log(event.type, event.data) // typed by the third generic of LiveNotes
  })
  return <button onClick={() => notes.send({ text: 'hi' })}>Send</button>
}
```

Do not calculate presence with `this.state.connectedUsers + 1` inside each component. Each browser tab mounts a separate component instance, so local state starts from its own value and can publish stale counts. Use the presence of the room, or a count in its state (`room.state.onlineCount`), as the source of truth.

## Error Handling

An action that throws reaches the client with a `code`. A plain `Error` arrives as `ACTION_FAILED`; throw `LiveError` to send your own code (framework codes are in `@fluxstack/live`, `protocol/errors.ts`).

```typescript
// Server-side - throw errors
import { LiveError } from '@fluxstack/live'

async submit() {
  if (!this.state.email) {
    throw new Error('Email required')                       // code: ACTION_FAILED
  }
  if (this.state.stock === 0) {
    throw new LiveError('OUT_OF_STOCK', 'Produto esgotado') // code: OUT_OF_STOCK
  }
  // Process...
}

// Client-side - catch errors
import { isLiveError } from '@fluxstack/live-react'

try {
  await form.submit()
} catch (error) {
  if (isLiveError(error, 'OUT_OF_STOCK')) {
    alert('Out of stock')
  } else if (error instanceof Error) {
    alert(error.message)
  }
}

// Or read it from the proxy
// form.$errorCode === 'AUTH_DENIED'
```

`@fluxstack/live` writes its own errors in English ("Rate limit exceeded", "Request timeout after 10000ms"). To show them
on screen in Portuguese, use `app/client/src/lib/live-errors.ts`, which picks the sentence by the code and keeps the text
of the errors your actions throw:

```tsx
import { liveErrorOf, liveErrorText } from '@client/src/lib/live-errors'

try {
  await form.submit()
} catch (error) {
  alert(liveErrorOf(error))
}

<p>{liveErrorText(form.$errorCode, form.$error)}</p>
```

## Performance Monitoring

Built-in performance tracking:

```typescript
import type { PerformanceMonitor } from '@fluxstack/live'

// Collected automatically: render times, action execution times, state changes, errors
declare const monitor: PerformanceMonitor // liveServer.performanceMonitor
declare const componentId: string

const metrics = monitor.getComponentMetrics(componentId) // metrics of one component (or null)
const all = monitor.getAllMetrics()
const alerts = monitor.getAlerts() // slow actions / renders
```

## Existing Components

The app includes these live components in `app/server/live/`:

| Component           | Description                              | Features                                           |
| ------------------- | ---------------------------------------- | -------------------------------------------------- |
| `LiveLocalCounter`  | Simple counter, no room events           | Direct state access, `declare`                     |
| `LiveCounter`       | Shared counter using typed `CounterRoom` | `$room(CounterRoom, roomId)`, `presence:changed`   |
| `LiveSharedCounter` | Shared counter using typed `CounterRoom` | `$room(CounterRoom, 'global')`, `presence:changed` |
| `LiveForm`          | Reactive form with server validation     | `updatableFields`, `validate`, `submit`            |
| `LivePingPong`      | Binary codec demo (msgpack)              | Typed `PingRoom`, round-trip timing                |
| `LiveRoomChat`      | Multi-room chat with directory           | `ChatRoom`, `DirectoryRoom`, password rooms        |
| `LiveProtectedChat` | Auth-required chat                       | `ProtectedChatRoom`, `static auth`, `actionAuth`   |
| `LiveAdminPanel`    | Admin panel with RBAC                    | Component + per-action auth, audit trail           |

## Component Organization

```
app/server/live/
├── LiveCounter.ts              # Shared counter using typed CounterRoom
├── LiveLocalCounter.ts         # Local counter (no room)
├── LiveForm.ts                 # Reactive form
├── LivePingPong.ts             # Binary codec demo
├── LiveSharedCounter.ts        # Typed room counter
├── LiveRoomChat.ts             # Multi-room chat
├── LiveProtectedChat.ts        # Auth-required chat
├── LiveAdminPanel.ts           # Admin panel with RBAC
├── rooms/                      # Typed LiveRoom definitions
│   ├── ChatRoom.ts
│   ├── CounterRoom.ts
│   ├── DirectoryRoom.ts
│   ├── PingRoom.ts
│   └── ProtectedChatRoom.ts    # a new file here is all it takes, in dev and in production

app/client/src/live/
├── AuthDemo.tsx
├── CounterDemo.tsx
├── FormDemo.tsx
├── PingPongDemo.tsx
├── RoomChatDemo.tsx
└── SharedCounterDemo.tsx
```

Each server file contains:

- `static componentName` - Component identifier
- `static publicActions` - **REQUIRED** whitelist of client-callable methods
- `static defaultState` - Initial state object
- `static logging` - Per-component console log control (optional)
- Component class extending `LiveComponent`
- Client link via `import type { Demo as _Client }`

## Advanced: Component Options

```typescript
export class MyComponent extends LiveComponent<typeof MyComponent.defaultState> {
  static $options = {
    deepDiff: true, // Enable deep diff for plain objects (default: true)
    roomDeepDiff: true, // Enable deep diff for room state (default: true)
    deepDiffDepth: 3, // Max recursion depth (default: 3)
    serverOnlyRoomState: false, // When true, client ROOM_STATE_SET is rejected
    recursiveProxy: false, // When true, nested mutations (this.state.a.b = 1) are synced too (default: false)
  }
}
```

## Testing

`@fluxstack/live-client/testing` runs a real `LiveServer` in memory with real clients: auth,
`publicActions`, `updatableFields`, rooms and reconnection are checked as in production. No browser,
no ports.

```ts
import { testLive } from '@fluxstack/live-client/testing'
import { LivePoll } from '@server/live/LivePoll'

it('counts a vote and refuses what is not public', async () => {
  const live = await testLive({ components: [LivePoll], rooms: [] })
  const ana = await live.connect({ user: { id: 'ana', roles: ['admin'] } })
  const poll = await ana.mount(LivePoll)

  await poll.call('voteCoffee')
  expect(poll.state.coffee).toBe(1)                    // the state has arrived when `call` resolves
  await expect(poll.call('reset')).rejects.toThrow()   // not in publicActions

  const bob = await (await live.connect()).mount(LivePoll)  // second client, anonymous
  await bob.waitFor((s) => s.coffee === 1)
  await ana.drop()                                          // connection loss; resolves when it is back
  await live.close()
})
```

- `component.set('field', value)` writes a field as `$field` does; `component.events` lists the room
  events received; `component.room(id)` is `$room(id)`.
- `client.goOffline()` / `goOnline()` keep a client away while others act; `client.login(user)` changes
  the user of an open connection.
- To test a screen, pass `live.transport` to `<LiveComponentsProvider transport={live.transport}>`.
- Call `await live.settle()` before `drop()` when the test looks at the state the component resumes
  with: the signed state is renewed a moment after each change.

## Critical Rules

**ALWAYS:**

- Define `static componentName` matching class name
- Define `static publicActions` listing ALL client-callable methods (MANDATORY)
- Define `static defaultState` inside the class
- Use `typeof ClassName.defaultState` for type parameter
- Change state through `this.state.field` (or `declare field: T` and `this.field`, consistently within the component)
- Use `onMount()` for async initialization (rooms, auth, data fetching)
- Use `onDestroy()` for cleanup (timers, connections) -- sync only
- Prefer typed `LiveRoom` state/methods for shared state and presence; use `emitRoomEventWithState` only for simple legacy untyped-room events
- Handle errors in actions (throw Error)
- Add client link: `import type { Demo as _Client } from '@client/...'`
- Use `$persistent` for data that should survive HMR reloads
- Use `static singleton = true` for shared cross-client state

**NEVER:**

- Omit `static publicActions` (component will deny ALL remote actions)
- Export separate `defaultState` constant (use static)
- Create constructor just to call super() (not needed)
- Forget `static componentName` (breaks minification)
- Override `destroy()` -- clean up in `onDestroy()`. An override that forgets `super.destroy()` leaks the component's rooms and timers
- Emit room events without subscribing first
- Store non-serializable data in state
- Use reserved names for state properties (id, state, ws, room, userId, $room, $rooms, $private, $persistent, broadcastToRoom, roomType)
- Use `static updatableFields = '*'` in a component whose state has something the client must not change: list the fields the screen writes
- Store sensitive data (tokens, API keys, secrets) in `state` -- use `$private` instead

**STATE UPDATES -- all auto-sync via Proxy:**

```typescript
// One property -> 1 STATE_DELTA
this.state.count++

// Same thing, when the class has `declare count: number`
this.count++

// Multiple properties -> use setState (1 STATE_DELTA for all)
this.setState({ a: 1, b: 2, c: 3 })

// Don't use setState for single property (unnecessary)
// this.setState({ count: this.count + 1 })
```

## Related

- [Live Auth](./live-auth.md) - Authentication for Live Components
- [Live Logging](./live-logging.md) - Per-component logging control
- [Live Rooms](./live-rooms.md) - Multi-room real-time communication
- [Live Upload](./live-upload.md) - Chunked file upload
- [Live Binary Delta](./live-binary-delta.md) - High-frequency binary state sync
- [Project Structure](../patterns/project-structure.md)
- [Type Safety Patterns](../patterns/type-safety.md)
- [Plugin System](../core/plugin-system.md)
