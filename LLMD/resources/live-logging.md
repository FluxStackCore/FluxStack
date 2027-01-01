# Live Logging

**Version:** @fluxstack/live 0.13.0 | **Updated:** 2026-12-27

> **Nota:** O recurso `static logging` é uma feature do `@fluxstack/live`, disponível mas não usada nos componentes de exemplo do FluxStack app.

## Quick Facts

- Per-component logging control — silent by default
- Output goes to the server console
- 6 categories: `lifecycle`, `messages`, `state`, `performance`, `rooms`, `websocket`
- `static logging` controls the logs of one component; `LIVE_LOGGING` controls the logs with no component
- `console.error` always visible regardless of config

## Per-Component (static logging)

```typescript
// app/server/live/LiveChat.ts
export class LiveChat extends LiveComponent<typeof LiveChat.defaultState> {
  static componentName = 'LiveChat'

  // ✅ All categories to console
  static logging = true

  // ✅ Or specific categories only (use one of the two forms):
  // static logging = ['lifecycle', 'rooms'] as const

  // ✅ Silent (default — omit property or set false)
  // No static logging needed
}
```

`LIVE_LOGGING` does not turn on the logs of a component: only its own `static logging` does.

## Global (LIVE_LOGGING env var)

Logs not tied to a specific component (denied mounts, uploads cleanup, state key, etc.):

```bash
# .env
LIVE_LOGGING=true                  # All global logs to console
LIVE_LOGGING=lifecycle,rooms       # Specific categories only
# (unset or 'false')              # Silent (default)
```

The variable is read once: restart the server after changing it.

## Categories

| Category      | What It Logs                                         |
| ------------- | ---------------------------------------------------- |
| `lifecycle`   | Mount, unmount, rehydration, recovery, migration     |
| `messages`    | Received/sent messages, file uploads                 |
| `state`       | Signing, backup, compression, encryption, validation |
| `performance` | Monitoring init, alerts, optimization suggestions    |
| `rooms`       | Room create/join/leave, emit, broadcast              |
| `websocket`   | Connection open/close, auth                          |

## Type Definition

```typescript
type LiveLogCategory = 'lifecycle' | 'messages' | 'state' | 'performance' | 'rooms' | 'websocket'

type LiveLogConfig = boolean | readonly LiveLogCategory[]
```

Use `as const` on arrays to get readonly tuple type:

```typescript
// ✅ Works with as const
static logging = ['lifecycle', 'messages'] as const
```

## API

The framework uses these functions; call `liveLog`/`liveWarn` in your components to follow the same rules:

```typescript
import { liveLog, liveWarn } from '@core/server/live'

// Printed only if the component has `static logging` for the category
liveLog('rooms', this.id, `Joined room '${roomId}'`)

// Same rule, with console.warn
liveWarn('performance', this.id, 'Slow query')

// No component (null): follows LIVE_LOGGING
liveLog('lifecycle', null, 'Cache warmed up')
```

## How It Works

1. **Mount**: `ComponentRegistry` reads `static logging` from the class and calls `registerComponentLogging(componentId, config)`
2. **Runtime**: `liveLog()`/`liveWarn()` check that registry before writing to the console
3. **Unmount**: `unregisterComponentLogging(componentId)` removes the entry
4. **Global logs**: Use the `LIVE_LOGGING` env var when `componentId` is `null`

## Files Reference

| File                                                                | Purpose                                 |
| ------------------------------------------------------------------- | --------------------------------------- |
| `packages/core/src/debug/LiveLogger.ts` (fluxstack-live)            | Logger, registry and category check     |
| `packages/core/src/component/ComponentRegistry.ts` (fluxstack-live) | Reads `static logging` on mount/unmount |
| `@core/server/live/index.ts`                                         | Re-exports `liveLog` and `liveWarn`     |

## Critical Rules

**ALWAYS:**

- Use `as const` on logging arrays for type safety
- Keep components silent by default (no `static logging`)
- Use specific categories instead of `true` when possible

**NEVER:**

- Use `console.log` directly in Live Component code — use `liveLog()`
- Forget that `console.error` is always visible (not gated)
- Enable `LIVE_LOGGING` in production

## Related

- [Live Components](./live-components.md) - Base component system
- [Live Rooms](./live-rooms.md) - Room system (logged under `rooms` category)
- [Environment Variables](../config/environment-vars.md) - `LIVE_LOGGING` reference
