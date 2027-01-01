# Live Upload (Chunked Upload)

**Version:** @fluxstack/live 0.13.0 | **Updated:** 2026-12-30

## Overview

FluxStack supports chunked file upload over the Live Components connection. The
client reads and sends one chunk at a time. The server keeps the chunks in memory
until the upload completes, then writes the file to `uploads/`.

Uploads are refused by default. Only a component mounted by the sender, whose class declares `static upload`, receives
files, so `static auth` decides who can send them:

```typescript
static auth = { required: true }
static upload = { maxSize: 5 * 1024 * 1024, types: ['image/*'] } // or `true`: only the server limits
```

Without `static auth`, anyone who opens the page can send files, and each file is public at `/api/uploads/<uuid>`.

## Security Features

### Implemented in LiveUpload.ts (example, not shipped in the app)

The app has no `LiveUpload` component or `/upload` page; create `app/server/live/LiveUpload.ts` from the example below. It implements these validations directly:

- **Filename length validation** - Must be 1-255 characters
- **Path traversal prevention** - Blocks `..`, `/`, `\` in filenames
- **Control character blocking** - Rejects null bytes and control chars (`\x00-\x1f`)
- **Windows reserved name blocking** - Rejects CON, PRN, AUX, NUL, COM1-4, LPT1-3
- **No extension blocking** - The app example does NOT block file extensions by default (comment says "configure per your application needs")

### Available in @fluxstack/live framework (FileUploadManager)

The `FileUploadManager` in `@fluxstack/live` core provides additional security features that applications can leverage. These are **available in the framework** but are handled at the framework transport layer, not in the `LiveUpload` component itself:

- **MIME type allowlist** - Configurable list of safe file types (default: images, PDF, text, JSON, archives)
- **Extension blocklist** - 25 dangerous extensions blocked (.exe, .bat, .sh, .js, .dll, .ps1, .vbs, etc.)
- **Double extension prevention** - Detects `malware.exe.jpg` style attacks
- **Magic bytes validation** - Verifies actual file content matches claimed MIME type on completion
- **Upload quota** - Configurable daily limit per user, or per IP when anonymous (default: 500MB/day)
- **File size limit** - Configurable max per file (default: 50MB)
- **Filename sanitization** - The file is saved under a random UUID; only the extension comes from the original name
- **Stale upload cleanup** - Abandoned uploads removed automatically (chunk timeout x2)
- **Custom file assembly** - Pluggable `assembleFile` handler for custom storage backends

### FileUploadManager Configuration

```typescript
// Configuration options available in @fluxstack/live
import type { ActiveUpload } from '@fluxstack/live'

interface FileUploadConfig {
  maxUploadSize?: number // Default: 50MB
  chunkTimeout?: number // Default: 30s
  maxBytesPerUser?: number // Default: 500MB/day
  maxBytesPerIp?: number // Default: 500MB/day, anonymous only
  quotaResetInterval?: number // Default: 24h
  maxActiveUploads?: number // Default: 1000 on the whole server
  maxActiveUploadsPerClient?: number // Default: 100
  maxActiveBytes?: number // Default: 1GB in memory
  publicPath?: string // Default: '/uploads'; the app sets '/api/uploads'
  allowedTypes?: string[] // Default: images, PDF, text, JSON, archives
  blockedExtensions?: string[] // Default: 25 dangerous extensions
  uploadsDir?: string // Default: './uploads'
  assembleFile?: (upload: ActiveUpload) => Promise<string> // Custom handler (ActiveUpload is exported by @fluxstack/live)
}
```

It is the `fileUpload` option of `LiveServer`. The FluxStack app sets only `publicPath` (`@core/server/live/websocket-plugin.ts`); the other defaults apply.

## Server: LiveUpload Component

```typescript
// app/server/live/LiveUpload.ts
import { LiveComponent } from '@core/types/types'

export class LiveUpload extends LiveComponent<typeof LiveUpload.defaultState> {
  static componentName = 'LiveUpload'
  static publicActions = ['startUpload', 'updateProgress', 'completeUpload', 'failUpload', 'reset'] as const
  static updatableFields = [] // state changes only through the actions
  static upload = true
  static defaultState = {
    status: 'idle' as 'idle' | 'uploading' | 'complete' | 'error',
    progress: 0,
    fileName: '',
    fileSize: 0,
    fileType: '',
    fileUrl: '',
    bytesUploaded: 0,
    totalBytes: 0,
    error: null as string | null,
  }

  async startUpload(payload: { fileName: string; fileSize: number; fileType: string }) {
    const fileName = payload.fileName

    // Validate filename length
    if (!fileName || fileName.length > 255) {
      throw new Error('Invalid file name: must be 1-255 characters')
    }

    // Block path traversal, null bytes, and control characters
    if (/[\x00-\x1f]/.test(fileName) || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
      throw new Error('Invalid file name: contains forbidden characters')
    }

    // Block Windows reserved names
    const baseName = (fileName.split('.')[0] ?? '').toUpperCase()
    const reserved = ['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM2', 'COM3', 'COM4', 'LPT1', 'LPT2', 'LPT3']
    if (reserved.includes(baseName)) {
      throw new Error('Invalid file name: reserved name')
    }

    // All file types allowed - no extension blocking in this example
    // Security note: Configure allowed extensions per your application needs

    this.setState({
      status: 'uploading',
      progress: 0,
      fileName: payload.fileName,
      fileSize: payload.fileSize,
      fileType: payload.fileType,
      fileUrl: '',
      bytesUploaded: 0,
      totalBytes: payload.fileSize,
      error: null,
    })

    return { success: true }
  }

  async updateProgress(payload: { progress: number; bytesUploaded: number; totalBytes: number }) {
    const progress = Math.max(0, Math.min(100, payload.progress))
    this.setState({
      progress,
      bytesUploaded: payload.bytesUploaded,
      totalBytes: payload.totalBytes,
    })

    return { success: true, progress }
  }

  async completeUpload(payload: { fileUrl: string }) {
    this.setState({
      status: 'complete',
      progress: 100,
      fileUrl: payload.fileUrl,
      error: null,
    })

    return { success: true }
  }

  async failUpload(payload: { error: string }) {
    this.setState({
      status: 'error',
      error: payload.error || 'Upload failed',
    })

    return { success: true }
  }

  async reset() {
    this.setState({ ...LiveUpload.defaultState })
    return { success: true }
  }
}
```

## Client: useLiveChunkedUpload

```tsx
// app/client/src/live/UploadDemo.tsx
'use client'
import { Live, useLiveChunkedUpload } from '@/core/client'
import { LiveUpload } from '@server/live/LiveUpload'

export function UploadDemo() {
  const live = Live.use(LiveUpload)
  const upload = useLiveChunkedUpload(live)

  return (
    <input
      type="file"
      onChange={(e) => {
        const file = e.target.files?.[0]
        if (file) void upload.uploadFile(file)
      }}
    />
  )
}
```

## Chunked Upload Flow

1. Client calls `startUpload()` (Live Component action) -- validates filename.
2. Client opens the upload and streams the chunks with `useChunkedUpload`. `FileUploadManager` checks size, type, extension and quota before accepting it.
3. Server (`FileUploadManager`) receives chunks and validates size/count.
4. On completion, `FileUploadManager` validates **magic bytes** against claimed MIME type.
5. Server assembles file in `uploads/` with UUID filename and returns `/api/uploads/...`.

## Magic Bytes Validation (framework level)

The `FileUploadManager` in `@fluxstack/live` validates actual file content against known magic byte signatures before assembling. This happens at the framework transport layer, not in the `LiveUpload` component:

| MIME Type          | Magic Bytes                                |
| ------------------ | ------------------------------------------ |
| `image/jpeg`       | `FF D8 FF`                                 |
| `image/png`        | `89 50 4E 47 0D 0A 1A 0A`                  |
| `image/gif`        | `47 49 46 38 37 61` or `47 49 46 38 39 61` |
| `image/webp`       | `52 49 46 46` (RIFF header)                |
| `application/pdf`  | `25 50 44 46` (%PDF)                       |
| `application/zip`  | `50 4B 03 04` or `50 4B 05 06`             |
| `application/gzip` | `1F 8B`                                    |

Text-based types (text/plain, text/csv, text/markdown, application/json, image/svg+xml) skip binary validation.

## Upload Quotas (framework level)

Set in `.env`, in MB. On a site open to visitors, lower the last one (`0`: only who logs in sends files):

```bash
LIVE_UPLOAD_MAX_FILE_MB=50        # one file, up to 1024
LIVE_UPLOAD_USER_MB_PER_DAY=500   # each logged-in user
LIVE_UPLOAD_IP_MB_PER_DAY=500     # each IP that is not logged in
```

They are managed by `FileUploadManager`:

- Quota is checked before upload starts
- Quota is reserved when upload begins (even if upload doesn't complete)
- Quotas reset daily, and when the server restarts: they are in memory
- Anonymous uploads are counted per IP (behind a proxy, set `TRUST_PROXY`)

```typescript
// Check user's remaining quota (framework API)
const usage = getLiveServer()!.fileUploadManager.getUserUploadUsage(userId)
// { used: 104857600, limit: 524288000, remaining: 419430400 }
```

> **Note:** Quota enforcement happens in `FileUploadManager.startUpload()`, which `LiveServer` calls after the `startUpload()` action of the component. If it refuses the file, the client calls `failUpload()`.

## Error Handling

- If an action throws, the error surfaces in `live.$error` (text) and `live.$errorCode` (e.g. `ACTION_FAILED`, or the code of a `LiveError`) on the client.
- Magic bytes validation failure: `"File content does not match claimed type 'image/jpeg'"`
- Quota exceeded: `"Upload quota exceeded for user."`
- Double extension: `"Suspicious double extension detected: .exe in malware.exe.jpg"`
- Path traversal: `"Invalid file name: contains forbidden characters"`
- Reserved name: `"Invalid file name: reserved name"`

## Files Involved

**Server**

- `app/server/live/LiveUpload.ts` -- the example component above (create it; not shipped)
- `FileUploadManager` (from `@fluxstack/live`, `LiveServer.fileUploadManager`) -- chunk handling, magic bytes, quotas, extension blocking, file assembly
- `LiveServer` (from `@fluxstack/live`) -- upload message routing; the user id comes from the connection, never from the client

**Client**

- `useChunkedUpload` (from `@fluxstack/live-react`, re-exported by `@/core/client`) -- streaming chunks
- `useLiveChunkedUpload` (same package) -- wrapper that drives the Live Component actions (`startUpload`, `updateProgress`, `completeUpload`, `failUpload`, `reset`)
