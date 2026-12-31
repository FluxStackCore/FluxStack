# Build System

**Version:** 1.25.0 | **Updated:** 2026-04-14

## Quick Facts

- Builder class: `FluxStackBuilder` in `core/build/index.ts`
- Dev command: `bun run dev` (hot reload with `--watch`)
- Build command: `bun run build` (production optimized)
- Modes: Full-stack, Frontend-only, Backend-only
- Bundler: Bun native bundler
- Frontend: Vite, in development and in the build
- Docker: image files generated in `dist/`; the project root also has a multi-stage `Dockerfile`

## Development Mode

### Full-Stack Development

```bash
bun run dev
# or
bun run core/cli/index.ts dev
```

**What Happens**:

1. Spawns `bun --watch core/dev/start.ts`, which imports `app/server/index.ts` and adds the error screen and the terminal output
2. Bun restarts the server when an imported file changes
3. Server starts on `PORT` (default: 3000)
4. Vite plugin starts Vite on `VITE_PORT` (default: 5173)
5. Pages, API and Vite assets are all served at `http://localhost:3000`

**Environment Variables**:

```bash
PORT=3000
VITE_PORT=5173
NODE_ENV=development
```

**File Watching**:

- Bun's `--watch` flag monitors all files the server imports; a change restarts the process, so in-memory state is lost
- Browser code is updated by Vite without restarting
- A new Live Component or room file in `app/server/live/` restarts the server by itself: `core/dev/watch-live.ts` rewrites the generated lists
- Types are checked by a separate `tsc --watch` started by the CLI (`core/dev/watch-types.ts`), so a restart does not start it over
- Errors and terminal output: [dev-errors.md](../reference/dev-errors.md)

### Frontend-Only Mode

```bash
bun run dev --frontend-only
# or
bun run dev:frontend
```

**What Happens**:

1. Spawns `bun --watch core/client/standalone-entry.ts`
2. Starts Vite dev server only
3. No backend server running
4. Useful for UI development

**Use Cases**:

- Pure frontend development
- Working with mock data
- UI component development
- Faster startup when backend not needed

### Backend-Only Mode

```bash
bun run dev --backend-only
# or
bun run dev:backend
```

**What Happens**:

1. Spawns `bun --watch core/dev/start.ts`, which imports `app/server/index.ts`
2. Starts Elysia server only
3. No Vite dev server
4. Vite plugin disabled

**Environment Variables**:

```bash
FLUXSTACK_MODE=backend-only
```

**Use Cases**:

- API development
- Testing backend logic
- Working with external frontend
- Faster startup when frontend not needed

`FLUXSTACK_MODE` is set by the CLI. Setting it in `.env` has no effect on `bun run dev`.

### Custom Ports

```bash
PORT=4000 VITE_PORT=8080 bun run dev
```

## Production Build

### Full Build

```bash
bun run build
# or
cross-env NODE_ENV=production bun run core/cli/index.ts build
```

**Build Process**:

1. Sync the version, validate the configuration and delete the previous `dist/` (`BUILD_CLEAN=false` keeps it; a folder outside the project or with source code is never deleted)
2. Build the client with Vite. With RSC (default) this creates the `client`, `rsc` and `ssr` bundles
   Images imported with `?image` become smaller WebP files if `sharp` is installed (see [Imagens](../reference/routing.md#imagens))
3. Generate the pages with a fixed address, plus the ones in `staticParams` (see [Page & Data Cache](../resources/page-cache.md))
4. Bundle the server with Bun
5. Meanwhile, `tsc` checks the types in its own process. A first check adds 10 to 20 s to the build and the next ones 1 to 2 s (the result is kept in `node_modules/.cache/fluxstack/`)
6. Write `.br` and `.gz` versions of the client files (`BUILD_COMPRESS`)
7. Write the Docker files, `package.json` and `.env` to `dist/`

A failure in the client, in a generated page or in the server, or a type error, ends the command with exit code 1.

To build despite type errors: `bun run build --skip-type-check`, or `BUILD_TYPE_CHECK=false` in the environment (small CI machines, where `tsc` needs about 1 GB). `--frontend-only` and `--backend-only` do not check types.

**Security notice.** At most once a day, `dev` and `build` send npm the name and version of the packages in `bun.lock` that came from the public registry, and print the known vulnerabilities (`core/cli/security-notice.ts`). It runs in the background: the build never waits for it, and any failure is silent. Shown: React, RSC, Elysia, Vite and `@fluxstack/*` at any severity, everything else when high or critical. Never sent: the project name, workspaces, folders, Git and tarball dependencies, packages from another registry. `SECURITY_CHECK=false` or `CI` turns it off.

**Output Structure**:

```
app/client/dist/         # Pages (RSC mode)
├── client/              # Files for the browser: JS, CSS, images
├── rsc/                 # Server render, and prerender/ with the generated pages
└── ssr/                 # HTML render

dist/
├── index.js             # Entry: sets NODE_ENV=production and loads server.js
├── server.js            # Bundled server
├── app/client/dist/     # Copy of the pages above
├── package.json         # Dependencies for Docker
├── .env                 # Copy of your .env with NODE_ENV=production
├── Dockerfile
├── docker-compose.yml
└── .dockerignore
```

`dist/.env` carries the secrets of your `.env`: keep the folder private. It does not go into the Docker image.

With `RSC_ENABLED=false` (SPA), the client goes to `dist/client/` (`CLIENT_OUTDIR`) with an `index.html`.

### Frontend-Only Build

```bash
bun run build --frontend-only
# or
bun run build:frontend
```

**What Happens**:

1. Runs the Vite build, and generates the pages in RSC mode
2. Outputs to `app/client/dist/` (RSC) or `dist/client/` (SPA)
3. No server bundle and no Docker files

Only the SPA output can be hosted as static files: RSC pages need the server.

### Backend-Only Build

```bash
bun run build --backend-only
# or
bun run build:backend
```

**What Happens**:

1. Runs Bun bundler only
2. Bundles `app/server/index.ts` to `dist/server.js`; `dist/index.js` loads it in production mode
3. No frontend build and no Docker files

**Use Cases**:

- API-only deployment
- Microservice deployment
- Separate backend deployment

## Build Configuration

### Build Options

From `config/system/build.config.ts`:

```typescript
{
  target: 'bun',              // Target of the server bundle
  outDir: 'dist',             // Output directory
  mode: 'production',         // Passed to build hooks
  sourceMaps: false,          // Generate source maps
  optimize: true,             // Run optimizer
  external: []                // External dependencies
}
```

### Client Build Options

From `config/system/client.config.ts`:

```typescript
{
  outDir: 'dist/client',      // Client output directory (SPA mode)
  sourceMaps: false,          // Generate source maps
  minify: true,               // Minify output
  target: 'esnext',           // Client build target
  assetsDir: 'assets',        // Assets folder inside outDir
  cssCodeSplit: true,         // Split CSS per chunk
  chunkSizeWarningLimit: 500, // Chunk size warning (KB)
  emptyOutDir: true           // Empty outDir before build
}
```

### Optimization Options

From the `optimization` section of `config/system/build.config.ts` (`buildConfig.optimization`):

```typescript
{
  compress: true,             // Write a .gz next to each js, css, html, json and svg in dist/
  bundleAnalyzer: false       // Print the total JS size
}
```

## Bundler

### Bun Bundler

**Features**:

- Native Bun bundler (fast)
- Supports TypeScript natively
- Source maps optional (`BUILD_SOURCE_MAPS`)
- The server bundle is not minified, so stack traces stay readable

**Server Bundling**:

```typescript
await bundler.bundleServer('app/server/index.ts')
```

**Output**:

- Single `dist/index.js` file
- All dependencies bundled
- `BUILD_EXTERNAL` leaves packages out of the bundle; build tools such as Vite and Tailwind are always left out

### Vite Bundler

**Features**:

- React Fast Refresh
- Hot Module Replacement (HMR)
- CSS preprocessing
- Asset optimization
- Code splitting

**Client Bundling**:

```typescript
await bundler.bundleClient({
  env: {
    VITE_BUILD_OUTDIR: 'dist/client',
    VITE_BUILD_SOURCEMAPS: 'false',
  },
})
```

The output folders are listed in [Full Build](#full-build).

## Optimizer

### Optimization Process

When `optimize: true`, it runs on `dist/` after the bundles are ready: it writes the `.br` and `.gz` versions of the client files (`BUILD_COMPRESS`) and, with
`BUILD_BUNDLE_ANALYZER`, prints the total JS size. Minification and code splitting of the client are done by Vite.

**Metrics Tracked**:

```typescript
{
  originalSize: number,       // Size before optimization
  optimizedSize: number,      // Size after optimization
  compressionRatio: number,   // Percentage saved
  duration: number            // Time taken
}
```

## Docker Configuration

### Dockerfile

Generated in `dist/Dockerfile`:

```dockerfile
FROM oven/bun:<your Bun version>-alpine AS production

WORKDIR /app

# Copy package.json first for better caching
COPY package.json ./

# Install dependencies
RUN bun install --frozen-lockfile

# Copy built application
COPY . .

# Create non-root user
RUN addgroup -g 1001 -S fluxstack && \
    adduser -S fluxstack -u 1001

# Set permissions
RUN chown -R fluxstack:fluxstack /app
USER fluxstack

# Environment variables
ENV NODE_ENV=production
ENV PORT=3000

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD bun run -e "fetch('http://localhost:3000/api/health').then(r => r.ok ? process.exit(0) : process.exit(1))" || exit 1

# Expose port
EXPOSE 3000

# Start the application
CMD ["bun", "run", "index.js"]
```

**Features**:

- Same Bun version that ran the build
- Alpine Linux (small image size)
- Non-root user (security)
- Health check (container orchestration)
- Frozen lockfile (reproducible builds)

### docker-compose.yml

Generated in `dist/docker-compose.yml`:

```yaml
version: "3.8"

services:
  fluxstack:
    build: .
    ports:
      - "3000:3000"
    env_file: .env
    environment:
      - NODE_ENV=production
      - PORT=3000
    restart: unless-stopped
    healthcheck:
      test:
        [
          "CMD",
          "bun",
          "run",
          "-e",
          "fetch('http://localhost:3000/api/health').then(r => r.ok ? process.exit(0) : process.exit(1))",
        ]
      interval: 30s
      timeout: 3s
      retries: 3
    deploy:
      resources:
        limits:
          memory: 512M
        reservations:
          memory: 256M
```

**Features**:

- Resource limits (memory)
- Health checks
- Restart policy
- Port mapping

### .dockerignore

Generated in `dist/.dockerignore`:

```
node_modules
.git
.gitignore
README.md
# Secrets come in at run time (env_file), never in the image
.env
.env.*
*.log
coverage
.vscode
.idea
```

**Purpose**: Keep secrets out of the image and reduce the Docker context

## Build Hooks

**`bun run build` does not run build hooks**: the plugins registered with `.use()` in `app/server/index.ts` do not take part, because importing that file
starts the server. `FluxStackBuilder` calls the hooks on the plugins of the registry it receives, so to use them run the
builder in your own script:

```typescript
import { FluxStackBuilder } from '@core/build'
import { fluxStackConfig } from '@config'
import { PluginRegistry } from '@fluxstack/plugin-kit'
import { myPlugin } from '../plugins/my-plugin'

const registry = new PluginRegistry({ settings: fluxStackConfig.plugins })
registry.registerSync(myPlugin)
const result = await new FluxStackBuilder(fluxStackConfig, registry).build()
if (!result.success) process.exitCode = 1
```

An error thrown by a build hook is logged and does not stop the build.

### onBeforeBuild

Execute before build starts:

```typescript
onBeforeBuild: async (context: BuildContext) => {
  // Validate environment
  // Generate code
  // Clean directories
}
```

### onBuild

Execute during build:

```typescript
onBuild: async (context: BuildContext) => {
  // Custom build steps
  // Generate assets
  // Transform code
}
```

### onBuildAsset

Execute for each built asset:

```typescript
onBuildAsset: async (context: BuildAssetContext) => {
  // context.assetPath - file path
  // context.assetType - 'js' | 'css' | 'html' | 'image' | 'font' | 'other'
  // context.size - file size
  // Optimize asset
  // Upload to CDN
  // Generate metadata
}
```

### onBuildComplete

Execute after successful build:

```typescript
onBuildComplete: async (context: BuildContext) => {
  // Upload artifacts
  // Send notifications
  // Update deployment
}
```

### onBuildError

Execute on build failure:

```typescript
onBuildError: async (context: BuildErrorContext) => {
  // context.error - the error
  // Log error
  // Send alert
  // Cleanup
}
```

## Pre-build Checks

Automatic checks before build:

1. **Version Sync**: Keep `package.json` and `core/utils/version.ts` equal
2. **Configuration Validation**: Ensure valid build config

## Build Summary

After successful build, displays:

```
✓ Build Completed Successfully

  Build Time:        5.2s
  Output Directory:  dist
  Client Assets:     10
  Total Size:        512 KB
  Compression:       50.00%
  Docker Ready:      ✓
```

## Deployment

### Docker Deployment

```bash
cd dist
docker build -t fluxstack-app .
docker run -p 3000:3000 --env-file .env fluxstack-app
```

Or with Docker Compose:

```bash
cd dist
docker compose up -d
```

### Direct Deployment

```bash
bun run start   # NODE_ENV=production bun dist/index.js, from the project root
```

## Performance Tips

1. **Use --frontend-only**: Faster builds when backend unchanged
2. **Use --backend-only**: Faster builds when frontend unchanged
3. **Disable Source Maps**: Faster production builds

## Troubleshooting

### Build Fails

- A page failed to generate: the message says which one and why. Use `RSC_PRERENDER=false` if the build has no database access
- Verify all dependencies installed
- Check TypeScript errors
- Validate configuration

### Large Bundle Size

- Check for duplicate dependencies
- Externalize large dependencies (`BUILD_EXTERNAL`)

### Slow Builds

- Disable source maps
- Generate fewer pages (`staticParams`, `RSC_PRERENDER=false`)

## Browser Cache

The build writes the list of the files it named after their content next to the client folder (`client.hashed.json`).
Those are kept by browsers for one year. Everything else, such as `app/client/public/`, for one hour.

## Related

- [Framework Lifecycle](./framework-lifecycle.md) - Build hooks integration
- [Plugin System](./plugin-system.md) - Build hook details
- [CLI Commands](../reference/cli-commands.md) - Build command options
