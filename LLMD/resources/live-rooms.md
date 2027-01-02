# Live Room System

**Version:** @fluxstack/live 0.15.0 | **Updated:** 2026-04-15

## Quick Facts

- **Two APIs:** Typed `$room(ChatRoom, 'lobby')` and untyped `$room('room-id')` — coexist
- **Typed rooms** have lifecycle hooks, private metadata, custom methods, join rejection
- **Untyped rooms** still work for simple pub/sub (backward compatible)
- Server-side room management — client cannot join typed rooms directly
- Events propagate to all room members automatically
- HTTP API integration for generic room events (webhooks, bots)
- Current app examples: `ChatRoom`, `DirectoryRoom`, `CounterRoom`, `PingRoom` and `ProtectedChatRoom`
- Powered by `@fluxstack/live` package

## Overview

The Room System enables real-time communication between Live Components. There are two levels:

1. **Typed Rooms (LiveRoom)** — Class-based rooms with lifecycle hooks, private state (`meta`), custom methods, and join validation. Ideal for rooms with business logic (chat with passwords, game rooms with rules).

2. **Untyped Rooms** — String-based `$room('id')` for simple pub/sub without a room class. Ideal for notifications, presence, simple event broadcasting.

Both are **server-side first**: the server controls membership, event routing, and state.

---

## Typed Rooms (LiveRoom)

### Creating a Room Class

Room classes live in `app/server/live/rooms/` and are auto-discovered on startup.

```typescript
// app/server/live/rooms/ChatRoom.ts
import { LiveRoom } from '@fluxstack/live'
import type { RoomJoinContext } from '@fluxstack/live'
import { createHash, randomBytes, timingSafeEqual } from 'crypto'

export interface ChatMessage {
  id: string
  user: string
  text: string
  timestamp: number
}

// Public state — synced to all room members via WebSocket
interface ChatState {
  messages: ChatMessage[]
  isPrivate: boolean
}

// What each person shows to the others in the room
interface ChatPerson {
  name: string
  typing: boolean
}

// Private metadata — NEVER leaves the server
interface ChatMeta {
  /** Server-only password hash in "salt:hash" format. Never sent to clients. */
  password: string | null
  createdBy: string | null
}

// Typed events emitted within the room
interface ChatEvents {
  'chat:message': ChatMessage
}

// The join payload comes from the client (unknown): read `password` only if it is a string
function readPassword(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null || !('password' in payload)) return undefined
  const { password } = payload
  return typeof password === 'string' ? password : undefined
}

export class ChatRoom extends LiveRoom<ChatState, ChatMeta, ChatEvents, ChatPerson> {
  // Required: unique room type name (used as prefix in compound IDs)
  static roomName = 'chat'

  // Keep who is in the room (see "Presence")
  static presence = true

  // Initial state templates (cloned per instance)
  static defaultState: ChatState = { messages: [], isPrivate: false }
  static defaultMeta: ChatMeta = { password: null, createdBy: null }

  // Room options
  static $options = { maxMembers: 100 }

  private static hashPassword(password: string): string {
    const salt = randomBytes(16).toString('hex')
    const hash = createHash('sha256')
      .update(salt + password)
      .digest('hex')
    return salt + ':' + hash
  }

  private static verifyPassword(password: string, stored: string): boolean {
    const [salt, hash] = stored.split(':')
    if (!salt || !hash) return false
    const computed = createHash('sha256')
      .update(salt + password)
      .digest('hex')
    const bufA = Buffer.from(computed, 'hex')
    const bufB = Buffer.from(hash, 'hex')
    return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
  }

  // === Lifecycle Hooks ===

  onJoin(ctx: RoomJoinContext) {
    // Validate password if room is protected
    if (this.meta.password) {
      const provided = readPassword(ctx.payload)
      if (!provided || !ChatRoom.verifyPassword(provided, this.meta.password)) {
        return false // Reject join
      }
    }
  }

  // === Custom Methods ===

  setPassword(password: string | null) {
    this.meta.password = password ? ChatRoom.hashPassword(password) : null
    this.setState({ isPrivate: password !== null })
  }

  addMessage(user: string, text: string) {
    const msg: ChatMessage = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      user,
      text,
      timestamp: Date.now(),
    }
    this.setState({ messages: [...this.state.messages.slice(-99), msg] })
    this.emit('chat:message', msg)
    return msg
  }
}
```

> **`emit` de um componente não volta para ele.** `this.$room(ChatRoom, id).emit(...)` chega a todos os outros da sala. Para mudar a
> tela de quem chamou, mude `this.state` na mesma ação, ou passe `{ includeSelf: true }`. Um `this.emit(...)` dentro da classe da sala,
> como o de `addMessage` acima, chega a todos.

### LiveRoom Base Class API

```typescript
abstract class LiveRoom<TState, TMeta, TEvents, TPresence> {
  // === Static Fields (required in subclass) ===
  static roomName: string                      // Unique type name (e.g. 'chat')
  static defaultState: object                  // Initial public state
  static defaultMeta: object                   // Initial private metadata
  static $options?: LiveRoomOptions             // { maxMembers?, deepDiff?, deepDiffDepth? }

  static presence?: boolean | { graceMs?: number }  // Keep who is in the room

  // === Instance Properties ===
  readonly id: string      // Compound ID (e.g. 'chat:lobby')
  state: TState            // Public state — synced to all members
  meta: TMeta              // Private metadata — NEVER sent to clients

  // === Framework Methods ===
  setState(updates: Partial<TState>): void     // Update & broadcast state
  emit<K extends keyof TEvents>(event: K, data: TEvents[K]): number  // Emit typed event
  emitWithState<K extends keyof TEvents>(event: K, data: TEvents[K], updates: Partial<TState>): number
  get memberCount(): number                     // Current member count

  // === Lifecycle Hooks (override in subclass) ===
  onJoin(ctx: RoomJoinContext): void | false | Promise<void | false>
  onLeave(ctx: RoomLeaveContext): void | Promise<void>
  onEvent(event: string, data: unknown, ctx: RoomEventContext): void | Promise<void>
  onCreate(): void | Promise<void>              // First member joined
  onDestroy(): void | false | Promise<void | false>
}
```

### Lifecycle Context Types

```typescript
interface RoomJoinContext {
  componentId: string
  session?: LiveAuthSession // Auth session of the joining peer (when authenticated)
  userId?: string // @deprecated: use session?.id
  payload?: unknown // Arbitrary data passed from room.join({ ... }) (validate it!)
  membership: TMembership // Per-member server-only bag, handed back to onLeave
}

interface RoomLeaveContext {
  componentId: string
  userId?: string
  reason: 'leave' | 'disconnect' | 'cleanup'
}

interface RoomEventContext {
  componentId: string
  userId?: string
}
```

### Public State vs Private Meta

|                | `state`                              | `meta`                            |
| -------------- | ------------------------------------ | --------------------------------- |
| **Visibility** | Synced to all room members           | Server-only, never leaves         |
| **Access**     | `this.state.x` / `this.setState({})` | `this.meta.x` (direct mutation)   |
| **Use for**    | Messages, counts, flags              | Passwords, secrets, internal data |
| **Broadcast**  | Yes, via deep diff                   | Never                             |

### Other Typed Room Examples

The app currently ships additional typed rooms beyond chat:

```typescript
// app/server/live/rooms/CounterRoom.ts
interface CounterState {
  count: number
  lastUpdatedBy: string | null
  onlineCount: number
}

interface CounterEvents {
  'counter:updated': { count: number; updatedBy: string }
  'presence:changed': { onlineCount: number }
}

export class CounterRoom extends LiveRoom<CounterState, {}, CounterEvents> {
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
}
```

```typescript
// app/server/live/rooms/PingRoom.ts
interface PingEvents {
  ping: { from: string; timestamp: number; seq: number }
  pong: { from: string; timestamp: number; seq: number; serverTime: number }
}

export class PingRoom extends LiveRoom<PingState, {}, PingEvents> {
  static roomName = 'ping'
  static defaultState = { onlineCount: 0, totalPings: 0, lastPingBy: null }
  static defaultMeta = {}

  // Typed rooms default to msgpack unless $options.codec overrides it.
  ping(username: string, seq: number) {
    const total = this.state.totalPings + 1
    this.setState({ totalPings: total, lastPingBy: username })
    this.emit('pong', { from: username, timestamp: Date.now(), seq, serverTime: Date.now() })
    return total
  }
}
```

`onlineCount` in these two rooms counts connected components, tabs included. To count or list people, use presence.

### Presence: who is in the room

`static presence = true` keeps one entry per person. The fourth generic of `LiveRoom` types what your components write.

```typescript
// Server, in a component: after joining
const room = this.$room(ChatRoom, 'lobby')
await room.join()
room.presence.set({ name: this.state.username })
room.presence.set({ typing: true }) // merges; `null` removes a field
room.presence.list // [{ id, tabs: 2, me: true, name: 'Ana', typing: true }]
```

```tsx
// Client: renders again when someone enters, leaves or changes
import type { ChatRoom } from '@server/live/rooms/ChatRoom'

const people = chat.$room<ChatRoom>('chat:lobby').presence
const typing = people.filter((person) => person.typing && !person.me)
```

- `id` is `$auth.session.id`, or a random id for a visitor who is not logged in. `tabs` is how many tabs the person has in the room. `me` marks whose screen this is.
- A person logged in with three tabs is one entry. Without login, each tab is a person.
- A lost connection stays in the list for 5 seconds, so coming back does not blink. Change it with `static presence = { graceMs: 10_000 }`. `leave()` and unmounting leave at once. Reloading the page without login makes a new person: the old one stays until the 5 seconds pass.
- What a tab wrote goes away with it: `typing: true` does not get stuck when the tab closes. Clear it with a timer when the person stops typing, as `LiveRoomChat` does.
- After a login or logout with the room open the entry is of the new user and starts empty. Write the name again in `onAuthChange()`.
- Only members of the room receive the list, but they receive all of it, ids included. Do not put an e-mail there. Limit: 2 KB per person.
- It is not in `room.state` and is never saved. Only what changed is sent: with 500 people, one of them typing costs 64 bytes for each.
- Several servers: with `roomPubSub` in the `LiveServer` the list includes the people on all of them. Messages and state of the room cross only with `relayRoomEvents` or `shareRoomState`, off by default ([live-redis](https://github.com/FluxStackCore/fluxstack-live/tree/main/packages/redis#readme)). How to turn them on: [Several servers](./several-servers.md).

### Using Typed Rooms in Components

```typescript
// app/server/live/LiveRoomChat.ts
import { ChatRoom } from './rooms/ChatRoom'

export class LiveRoomChat extends LiveComponent<typeof LiveRoomChat.defaultState> {
  static publicActions = ['joinRoom', 'sendMessage'] as const

  async joinRoom(payload: { roomId: string; password?: string }) {
    // $room(Class, instanceId) — returns typed handle with custom methods
    const room = this.$room(ChatRoom, payload.roomId)

    // Join with payload (passed to onJoin lifecycle hook).
    // join() is async: await it to know whether onJoin rejected.
    const result = await room.join({ password: payload.password })

    // Check rejection
    if (result.rejected) {
      return { success: false, error: result.reason }
    }

    // Access room state (public)
    const messages = room.state.messages

    // Access room meta (private, server-only)
    const createdBy = room.meta.createdBy

    // Call custom methods
    room.addMessage('System', 'Welcome!')
    room.setPassword('new-password')

    // Listen for typed events
    room.on('chat:message', (msg) => {
      // Update component state to sync with frontend
      this.setState({ messages: [...this.state.messages, msg] })
    })

    // Usually custom methods emit events. Direct emit is available for custom events.
    // room.emit('chat:message', { id: '1', user: 'Bot', text: 'Hi', timestamp: Date.now() })

    // Framework properties
    console.log(room.id) // 'chat:lobby'
    console.log(room.memberCount) // 5
    console.log(room.state) // { messages: [...], isPrivate: true }

    return { success: true }
  }
}
```

### Rejoining After Reload or Reconnection

State survives a reload or a dropped connection; room membership does not. Without
this, the screen shows the room open but no message arrives:

```typescript
protected override onRehydrate() {
  // the instance is new: join the rooms the state says I was in
  for (const { id } of this.state.rooms) void this.enterRoom(id)
}
```

Password rooms: do not keep the password in the state; ask for it again.
Full example: `app/server/live/LiveRoomChat.ts`.

### Compound Room IDs

Typed rooms use compound IDs: `${roomName}:${instanceId}`

```
ChatRoom + 'lobby'     -> 'chat:lobby'
ChatRoom + 'vip'       -> 'chat:vip'
CounterRoom + 'global' -> 'counter:global'
```

This allows multiple instances of the same room type. The `RoomRegistry` resolves the class from the compound ID automatically.

### Saving the Room in the Database

The state of a room lives in the memory of the server: when it restarts, the people come back by themselves, and the room comes back empty. To keep it, read it
in `onCreate`, which runs before the first person enters, and write to the database before changing the state:

```typescript
import { LiveRoom } from '@fluxstack/live'
import { db } from '@server/db'

interface Card { id: number; text: string }

export class BoardRoom extends LiveRoom<{ cards: Card[] }> {
  static override roomName = 'board'
  static override defaultState = { cards: [] as Card[] }

  override async onCreate() {
    this.setState({ cards: db().query<Card, [string]>('SELECT id, text FROM cards WHERE board = ?').all(this.id) })
  }

  add(text: string) {
    const { lastInsertRowid } = db().query('INSERT INTO cards (board, text) VALUES (?, ?)').run(this.id, text)
    this.setState({ cards: [...this.state.cards, { id: Number(lastInsertRowid), text }] })
  }
}
```

For what changes many times a second, like the position of a card being dragged, write only when the person lets go.

### Reading the Room on the Screen

A component that has joined a room does not need to copy its state. The screen reads it directly, and renders again when it changes:

```tsx
const board = Live.use(LiveBoard)
const { cards } = board.$room<BoardRoom>('board:main').state
```

### Room Auto-Discovery

Room classes in `app/server/live/rooms/` are auto-discovered on startup. Any exported class that extends `LiveRoom` is registered automatically.

```
app/server/live/rooms/
  ChatRoom.ts        -> registered as 'chat'
  DirectoryRoom.ts   -> registered as 'directory'
  CounterRoom.ts     -> registered as 'counter'
  PingRoom.ts        -> registered as 'ping'
  ProtectedChatRoom.ts -> registered as 'protected-chat'
```

No manual registration needed. The `websocket-plugin.ts` scans the directory and passes discovered rooms to `LiveServer`.

### Join Rejection

Typed rooms can reject joins in the `onJoin` hook:

```typescript
class VIPRoom extends LiveRoom<State, Meta, Events> {
  static roomName = 'vip'

  onJoin(ctx: RoomJoinContext) {
    // Reject if caller does not satisfy room-specific rules (the payload is `unknown`)
    const { token } = (ctx.payload ?? {}) as { token?: unknown }
    if (this.meta.requiredToken && token !== this.meta.requiredToken) {
      return false
    }

    // Reject if room is full (also handled automatically by maxMembers)
    if (this.memberCount >= 10) {
      return false
    }

    // Accept (return void)
  }
}
```

On the component side:

```typescript
const room = this.$room(VIPRoom, 'exclusive')
const result = await room.join({ token: '1234' })

if (result.rejected) {
  return { success: false, error: result.reason }
}
```

### Server-Only Join Enforcement

Clients cannot join typed rooms directly via WebSocket. The join MUST happen through a component action on the server. If a client attempts to send a `ROOM_JOIN` message for a typed room, it receives an error:

```
"Room requires server-side join via component action"
```

This ensures all join logic (password validation, authorization, etc.) runs on the server.

---

## Shared Room Directory Pattern

When users can create rooms dynamically, other users need to discover them. The **DirectoryRoom** pattern solves this:

```typescript
// app/server/live/rooms/DirectoryRoom.ts
import { LiveRoom } from '@fluxstack/live'

export interface DirectoryEntry {
  id: string
  name: string
  isPrivate: boolean
  createdBy: string
}

interface DirectoryState {
  rooms: DirectoryEntry[]
}

interface DirectoryEvents {
  'room:added': DirectoryEntry
  'room:removed': { id: string }
}

export class DirectoryRoom extends LiveRoom<DirectoryState, {}, DirectoryEvents> {
  static roomName = 'directory'
  static defaultState: DirectoryState = { rooms: [] }
  static defaultMeta = {}

  addRoom(entry: DirectoryEntry) {
    this.setState({
      rooms: [...this.state.rooms.filter((r) => r.id !== entry.id), entry],
    })
    this.emit('room:added', entry)
  }

  removeRoom(id: string) {
    this.setState({
      rooms: this.state.rooms.filter((r) => r.id !== id),
    })
    this.emit('room:removed', { id })
  }
}
```

**Usage in component:**

```typescript
export class LiveRoomChat extends LiveComponent<...> {
  constructor(initialState, ws, options) {
    super(initialState, ws, options)

    // All instances auto-join the directory
    const dir = this.$room(DirectoryRoom, 'main')
    // join() is async: the room instance only exists after it resolves
    dir.join()
      .then(() => {
        // Load existing rooms
        this.setState({ customRooms: dir.state.rooms || [] })
      })
      .catch((error: unknown) => console.error('failed to join directory room:', error))

    // Listen for real-time updates
    dir.on('room:added', (entry) => {
      this.setState({ customRooms: [...this.state.customRooms, entry] })
    })
  }

  async createRoom(payload: { roomId: string; roomName: string; password?: string }) {
    const room = this.$room(ChatRoom, payload.roomId)
    await room.join()

    if (payload.password) room.setPassword(payload.password)

    // Register in directory — all connected users see it immediately
    this.$room(DirectoryRoom, 'main').addRoom({
      id: payload.roomId,
      name: payload.roomName,
      isPrivate: !!payload.password,
      createdBy: this.state.username
    })
  }
}
```

**Flow:**

```
User A creates room     → DirectoryRoom.addRoom()
                         → emit('room:added', entry)
                         → All LiveRoomChat instances receive event
                         → Each updates customRooms in component state
                         → Each frontend sees the new room in sidebar
```

---

## Password-Protected Rooms

Complete implementation using `meta` (server-only) and `onJoin` validation:

### 1. Room Class

```typescript
// ChatMeta.password is NEVER sent to clients.
// Store a hash such as "salt:hash", not the plaintext password.
interface ChatMeta {
  password: string | null
  createdBy: string | null
}

class ChatRoom extends LiveRoom<ChatState, ChatMeta, ChatEvents> {
  static defaultMeta: ChatMeta = { password: null, createdBy: null }

  // Implement these with a salted hash and constant-time comparison
  // (see full ChatRoom example above).
  private static hashPassword(password: string): string {
    throw new Error('see full example')
  }
  private static verifyPassword(password: string, stored: string): boolean {
    throw new Error('see full example')
  }

  setPassword(password: string | null) {
    this.meta.password = password ? ChatRoom.hashPassword(password) : null
    this.setState({ isPrivate: password !== null }) // Visible to clients
  }

  onJoin(ctx: RoomJoinContext) {
    if (this.meta.password) {
      const provided = readPassword(ctx.payload) // see full example
      if (!provided || !ChatRoom.verifyPassword(provided, this.meta.password)) {
        return false // Wrong password → rejected
      }
    }
    // Password correct or no password → accepted
  }
}
```

### 2. Component Action

```typescript
async joinRoom(payload: { roomId: string; password?: string }) {
  const room = this.$room(ChatRoom, payload.roomId)
  const result = await room.join({ password: payload.password })
  //                              ^^^^^^^^^ passed to onJoin ctx.payload

  if (result.rejected) {
    return { success: false, error: 'Invalid password' }
  }
  return { success: true }
}

async createRoom(payload: { roomId: string; roomName: string; password?: string }) {
  const room = this.$room(ChatRoom, payload.roomId)
  await room.join()  // Creator joins without password (first join, no password set yet)

  if (payload.password) {
    room.setPassword(payload.password)  // Now set password for future joiners
  }
  room.meta.createdBy = this.state.username
}
```

### 3. Frontend

```tsx
// Password prompt when clicking a private room
const handleJoinRoom = async (roomId: string, roomName: string, isPrivate?: boolean) => {
  if (isPrivate) {
    showPasswordModal(roomId, roomName)
    return
  }
  const result = await chat.joinRoom({ roomId, roomName })
  if (result && !result.success) {
    // Rejected — maybe password-protected, show prompt
    showPasswordModal(roomId, roomName)
  }
}

// Submit with password
const handlePasswordSubmit = async () => {
  const result = await chat.joinRoom({
    roomId: prompt.roomId,
    roomName: prompt.roomName,
    password: passwordInput,
  })
  if (result && !result.success) {
    showError('Invalid password')
  }
}
```

---

## Keeping your own list of rooms

`join()` and `leave()` are queued per room, so quick clicks always end in the last thing asked. If the component
keeps its own record (`state.rooms`, a `Map` of listeners), update it **after** the `await`, in both directions:

```typescript
async leaveRoom({ roomId }: { roomId: string }) {
  await this.$room(ChatRoom, roomId).leave()
  // Before the await, a join still in progress would put the room back on the list
  this.setState({ rooms: this.state.rooms.filter((id) => id !== roomId) })
}
```

## Untyped Rooms (Legacy)

The string-based API still works for simple pub/sub without a room class:

```typescript
// Join/leave
this.$room('notifications').join()
this.$room('notifications').leave()

// Emit/listen
this.$room('notifications').emit('alert', { msg: 'hey' })
this.$room('notifications').on('alert', (data) => {
  this.setState({ alerts: [...this.state.alerts, data] })
})

// Everyone else gets it, not the component that emitted. To include it:
this.$room('notifications').emit('alert', { msg: 'hey' }, { includeSelf: true })

// Room state: reaches everyone in the room, the caller included
this.$room('notifications').setState({ lastAlert: Date.now() })
const state = this.$room('notifications').state

// Default room shorthand (via options.room)
this.$room.emit('event', data)
this.$room.on('event', handler)

// List all joined rooms
const rooms = this.$rooms // ['notifications', 'chat:lobby']
```

### Typed vs Untyped Comparison

| Feature          | Typed `$room(Class, id)`             | Untyped `$room('id')`    |
| ---------------- | ------------------------------------ | ------------------------ |
| Lifecycle hooks  | onJoin, onLeave, onCreate, onDestroy | None                     |
| Private metadata | `meta` (server-only)                 | None                     |
| Custom methods   | addMessage(), setPassword(), etc.    | None                     |
| Join rejection   | `return false` in onJoin             | Not possible             |
| Type safety      | Full (state, events, methods)        | None                     |
| Server-only join | Enforced                             | Client can join directly |
| Max members      | `$options.maxMembers`                | No limit                 |
| Browser `emit()` | Only the ones in `$options.clientEvents` (default: none) | Any event |
| Auto-discovery   | Yes (rooms/ directory)               | N/A                      |
| Use case         | Complex room logic                   | Simple pub/sub           |

**Both can be used in the same component:**

```typescript
// Typed room for chat
const chat = this.$room(ChatRoom, 'lobby')
chat.addMessage('user', 'hello')

// Untyped room for presence
this.$room('presence').join()
this.$room('presence').emit('online', { user: 'John' })
```

---

## Complete Example: Chat with Password Rooms

### Server — Room Classes

```
app/server/live/rooms/
  ChatRoom.ts       — Chat room with messages, password, lifecycle
  DirectoryRoom.ts  — Shared room directory for room discovery
```

### Server — Component

```typescript
// app/server/live/LiveRoomChat.ts
import { LiveComponent, type FluxStackWebSocket } from '@core/types/types'
import { ChatRoom } from './rooms/ChatRoom'
import { DirectoryRoom } from './rooms/DirectoryRoom'
import type { ChatMessage } from './rooms/ChatRoom'
import type { DirectoryEntry } from './rooms/DirectoryRoom'

export class LiveRoomChat extends LiveComponent<typeof LiveRoomChat.defaultState> {
  static componentName = 'LiveRoomChat'
  static publicActions = ['createRoom', 'joinRoom', 'leaveRoom', 'switchRoom', 'sendMessage', 'setUsername'] as const
  static updatableFields = [] as const
  static mountFields = ['username'] as const // sent once, in `initialState`
  static defaultState = {
    username: '',
    activeRoom: null as string | null,
    rooms: [] as { id: string; name: string; isPrivate: boolean }[],
    messages: {} as Record<string, ChatMessage[]>,
    customRooms: [] as DirectoryEntry[],
  }

  private roomListeners = new Map<string, (() => void)[]>()
  private directoryUnsubs: (() => void)[] = []

  constructor(
    initialState: Partial<typeof LiveRoomChat.defaultState> = {},
    ws: FluxStackWebSocket,
    options?: { room?: string; userId?: string },
  ) {
    super(initialState, ws, options)

    // Auto-join directory for room discovery (join() is async)
    const dir = this.$room(DirectoryRoom, 'main')
    dir
      .join()
      .then(() => this.setState({ customRooms: dir.state.rooms || [] }))
      .catch((error: unknown) => console.error('failed to join directory room:', error))

    const unsubAdd = dir.on('room:added', (entry: DirectoryEntry) => {
      const current = this.state.customRooms.filter((r) => r.id !== entry.id)
      this.setState({ customRooms: [...current, entry] })
    })
    const unsubRemove = dir.on('room:removed', (data: { id: string }) => {
      this.setState({ customRooms: this.state.customRooms.filter((r) => r.id !== data.id) })
    })
    this.directoryUnsubs = [unsubAdd, unsubRemove]
  }

  async createRoom(payload: { roomId: string; roomName: string; password?: string }) {
    const room = this.$room(ChatRoom, payload.roomId)
    const result = await room.join()
    if (result.rejected) return { success: false, error: result.reason }

    if (payload.password) room.setPassword(payload.password)
    room.meta.createdBy = this.state.username || 'Anonymous'

    // Register in directory so all users see it
    this.$room(DirectoryRoom, 'main').addRoom({
      id: payload.roomId,
      name: payload.roomName,
      isPrivate: !!payload.password,
      createdBy: this.state.username || 'Anonymous',
    })

    const unsub = room.on('chat:message', (msg: ChatMessage) => {
      const msgs = this.state.messages[payload.roomId] || []
      this.setState({ messages: { ...this.state.messages, [payload.roomId]: [...msgs, msg].slice(-100) } })
    })
    this.roomListeners.set(payload.roomId, [unsub])

    this.setState({
      activeRoom: payload.roomId,
      rooms: [
        ...this.state.rooms.filter((r) => r.id !== payload.roomId),
        { id: payload.roomId, name: payload.roomName, isPrivate: !!payload.password },
      ],
      messages: { ...this.state.messages, [payload.roomId]: [] },
    })
    return { success: true, roomId: payload.roomId }
  }

  async joinRoom(payload: { roomId: string; roomName?: string; password?: string }) {
    if (this.roomListeners.has(payload.roomId)) {
      this.setState({ activeRoom: payload.roomId })
      return { success: true, roomId: payload.roomId }
    }

    const room = this.$room(ChatRoom, payload.roomId)
    const result = await room.join({ password: payload.password })
    if (result.rejected) return { success: false, error: 'Invalid password' }

    const unsub = room.on('chat:message', (msg: ChatMessage) => {
      const msgs = this.state.messages[payload.roomId] || []
      this.setState({ messages: { ...this.state.messages, [payload.roomId]: [...msgs, msg].slice(-100) } })
    })
    this.roomListeners.set(payload.roomId, [unsub])

    this.setState({
      activeRoom: payload.roomId,
      rooms: [
        ...this.state.rooms.filter((r) => r.id !== payload.roomId),
        { id: payload.roomId, name: payload.roomName || payload.roomId, isPrivate: room.state.isPrivate },
      ],
      messages: { ...this.state.messages, [payload.roomId]: room.state.messages || [] },
    })
    return { success: true, roomId: payload.roomId }
  }

  async sendMessage(payload: { text: string }) {
    const roomId = this.state.activeRoom
    if (!roomId) throw new Error('No active room')
    // Custom method on ChatRoom — emits 'chat:message' event,
    // which the handler above catches and updates component state
    const room = this.$room(ChatRoom, roomId)
    const message = room.addMessage(this.state.username || 'Anonymous', payload.text.trim())
    return { success: true, message }
  }

  protected onDestroy() {
    for (const fns of this.roomListeners.values()) fns.forEach((fn) => fn())
    this.roomListeners.clear()
    this.directoryUnsubs.forEach((fn) => fn())
    this.directoryUnsubs = []
  }
}
```

### Frontend

```tsx
// app/client/src/live/RoomChatDemo.tsx
'use client'
import { Live } from '@/core/client'
import { LiveRoomChat } from '@server/live/LiveRoomChat'

export function RoomChatDemo() {
  const chat = Live.use(LiveRoomChat, {
    initialState: { ...LiveRoomChat.defaultState, username: 'User123' },
  })

  // Joined rooms from component state
  const joinedRoomIds = chat.$state.rooms.map((r) => r.id)

  // Custom rooms from shared directory (visible to ALL users)
  const customRooms = chat.$state.customRooms || []

  // Combine default + custom rooms for sidebar
  const allRooms = [...DEFAULT_ROOMS, ...customRooms.filter((r) => !DEFAULT_ROOMS.some((d) => d.id === r.id))]

  // Join with password handling
  const handleJoinRoom = async (roomId: string, roomName: string, isPrivate?: boolean) => {
    if (joinedRoomIds.includes(roomId)) {
      await chat.switchRoom({ roomId })
      return
    }
    if (isPrivate) {
      showPasswordPrompt(roomId, roomName)
      return
    }
    const result = await chat.joinRoom({ roomId, roomName })
    if (result && !result.success) {
      showPasswordPrompt(roomId, roomName) // Might be password-protected
    }
  }

  // Create room with optional password
  const handleCreateRoom = async (name: string, password?: string) => {
    const roomId = name
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
    await chat.createRoom({ roomId, roomName: name, password })
  }
}
```

---

## Event Flow Diagrams

### Message Flow (Typed Room)

```
  Frontend A              Server                Frontend B
     │                      │                      │
     │  sendMessage()       │                      │
     │─────────────────────>│                      │
     │                      │                      │
     │                      │  ChatRoom.addMessage()
     │                      │  ├─ setState(messages)     // room state updated
     │                      │  └─ emit('chat:message')   // event to all members
     │                      │                      │
     │                      │  A's on('chat:message')
     │                      │  └─ component.setState()
     │  <state update>      │                      │
     │<─────────────────────│                      │
     │                      │                      │
     │                      │  B's on('chat:message')
     │                      │  └─ component.setState()
     │                      │  <state update>      │
     │                      │─────────────────────>│
```

### Password Join Flow

```
  Frontend              Component               ChatRoom
     │                      │                      │
     │  joinRoom(password)  │                      │
     │─────────────────────>│                      │
     │                      │                      │
     │                      │  room.join({password})
     │                      │─────────────────────>│
     │                      │                      │
     │                      │             onJoin(ctx)
     │                      │             ctx.payload.password
     │                      │             vs meta.password
     │                      │                      │
     │                      │  {rejected: true}    │  (wrong password)
     │                      │<─────────────────────│
     │                      │                      │
     │  {success: false}    │                      │
     │<─────────────────────│                      │
     │                      │                      │
     │  Show error toast    │                      │
```

### Room Discovery Flow

```
  User A                DirectoryRoom           User B
     │                      │                      │
     │  createRoom()        │                      │
     │  dir.addRoom(entry)  │                      │
     │─────────────────────>│                      │
     │                      │                      │
     │                      │  emit('room:added')  │
     │                      │─────────────────────>│
     │                      │                      │
     │                      │  B's on('room:added')│
     │                      │  setState(customRooms)
     │                      │                      │
     │                      │         New room appears in B's sidebar
```

---

## HTTP API Integration

Send generic room events from external systems via REST API. These endpoints use `getLiveServer().roomManager.emitToRoom(roomId, event, data)` and therefore target the exact room id you pass.

For typed rooms, use the compound id (`chat:general`, `counter:global-counter`, `ping:global`). Also make sure the emitted event name matches what components are listening for. The demo `LiveRoomChat` listens for `chat:message` through `ChatRoom.addMessage()`; the convenience `POST /api/rooms/:roomId/messages` endpoint emits `message:new`, so it is best treated as a generic/untyped-room example unless you add a bridge listener for that event.

In production these routes answer 403 unless `LIVE_API_TOKEN` is set and sent as `Authorization: Bearer <token>`. In development they are open, but a POST still needs the CSRF token or any `Authorization: Bearer` value: with the variable
empty, the commands below answer 400.

```bash
LIVE_API_TOKEN=dev   # in production, the token of the server

# Send a generic message event to an untyped room
curl -X POST http://localhost:3000/api/rooms/notifications/messages \
  -H "Authorization: Bearer $LIVE_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"user": "Webhook Bot", "text": "New deployment completed!"}'

# Emit a custom event to a typed room by compound id
curl -X POST http://localhost:3000/api/rooms/chat:general/emit \
  -H "Authorization: Bearer $LIVE_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"event": "chat:message", "data": {"id":"api-1","user":"Webhook Bot","text":"Hello","timestamp":1710000000000}}'

# Get room stats
curl http://localhost:3000/api/rooms/stats -H "Authorization: Bearer $LIVE_API_TOKEN"
```

---

## Room Manager API

Direct access for advanced use cases:

```typescript
import { getLiveServer } from '@core/server/live'

// Works in routes, Server Actions and background jobs; null before the server starts
const roomManager = getLiveServer()!.roomManager

// Membership
roomManager.joinRoom(componentId, roomId, ws, initialState, options, joinContext)
roomManager.leaveRoom(componentId, roomId, leaveReason)
roomManager.cleanupComponent(componentId)

// Events & State
roomManager.emitToRoom(roomId, event, data, excludeComponentId)
roomManager.setRoomState(roomId, updates, excludeComponentId)
roomManager.getRoomState(roomId)

// Queries
roomManager.isInRoom(componentId, roomId)
roomManager.getComponentRooms(componentId)
roomManager.getMemberCount(roomId)
roomManager.getRoomInstance(roomId) // Get LiveRoom instance (typed rooms only)
roomManager.getStats()
```

---

## Best Practices

**DO:**

- Use typed rooms for rooms with business logic (auth, validation, custom methods)
- Use `meta` for sensitive data (passwords, tokens, internal flags)
- Use `onJoin` to validate/reject joins
- Register event handlers with `room.on()` in joinRoom actions
- Use the DirectoryRoom pattern when users create rooms dynamically
- Clean up listeners in `onDestroy()`
- Load existing room state on join: `room.state.messages`

**DON'T:**

- Store sensitive data in `state` (it's synced to all clients)
- Forget to check `result.rejected` after `room.join()`
- Update component state directly in `sendMessage` when using room events (causes duplicates)
- Rely on untyped rooms for rooms with security requirements
- Skip the DirectoryRoom when users need to discover dynamically-created rooms

**Common Pitfall — Duplicate Messages:**

```typescript
// WRONG: event handler + manual setState = duplicate
async sendMessage(payload: { text: string }) {
  const room = this.$room(ChatRoom, roomId)
  room.addMessage(user, text)  // emits 'chat:message' → handler updates state
  // DON'T also do: this.setState({ messages: [...msgs, msg] })
}

// CORRECT: let the event handler do all the work
async sendMessage(payload: { text: string }) {
  const room = this.$room(ChatRoom, roomId)
  room.addMessage(user, text)  // event handler catches it for ALL members
}
```

---

## Files Reference

| File                                     | Purpose                                  |
| ---------------------------------------- | ---------------------------------------- |
| `app/server/live/rooms/ChatRoom.ts`      | Example typed room with password support |
| `app/server/live/rooms/DirectoryRoom.ts` | Shared room directory for discovery      |
| `app/server/live/LiveRoomChat.ts`        | Chat component using typed rooms         |
| `app/client/src/live/RoomChatDemo.tsx`   | Frontend React component                 |
| `@core/server/live/websocket-plugin.ts`   | Room auto-discovery and LiveServer setup |

### @fluxstack/live Package Files

| File                                                         | Purpose                                  |
| ------------------------------------------------------------ | ---------------------------------------- |
| `packages/core/src/rooms/LiveRoom.ts`                        | LiveRoom base class                      |
| `packages/core/src/rooms/RoomRegistry.ts`                    | Room type → class mapping                |
| `packages/core/src/rooms/LiveRoomManager.ts`                 | Room membership, broadcasting, lifecycle |
| `packages/core/src/component/managers/ComponentRoomProxy.ts` | `$room` proxy (typed + untyped)          |
| `packages/core/src/server/LiveServer.ts`                     | Server-side join enforcement             |

## Related

- [Live Components](./live-components.md) - Base component system
- [Live Auth](./live-auth.md) - Authentication for Live Components
- [Routes with Eden Treaty](./routes-eden.md) - HTTP API patterns
- [Type Safety](../patterns/type-safety.md) - TypeScript patterns
