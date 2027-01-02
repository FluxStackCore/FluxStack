# Environment Variables Reference

**Version:** 1.26.0 | **Updated:** 2026-04-14

## Quick Facts

- All env vars have defaults: none is required, in production either
- An empty variable (`PORT=`) counts as not set
- Type casting automatic (strings → numbers/booleans)
- Validation on startup: an invalid number, boolean, JSON or enum value stops the boot
- Defined in `@core/config/system/*.config.ts` (the framework's) and in your `config/*.config.ts`

## Application

| Variable             | Type    | Default                     | Description                                                                               | Config File   |
| -------------------- | ------- | --------------------------- | ----------------------------------------------------------------------------------------- | ------------- |
| `APP_URL`            | string  | empty                       | Public address of the site (`https://site.com`): completes canonical, `og:image` and the sitemap, and goes in the links of [account e-mails](../resources/account-emails.md), which production does not send without it | app.config.ts |
| `APP_LANG`           | string  | `'pt-BR'`                   | `<html lang>` of the pages; unused with [several languages](../resources/i18n.md)                                                              | app.config.ts |
| `APP_NAME`           | string  | `'fluxstack-app'`           | Application name                                                                          | app.config.ts |
| `APP_VERSION`        | string  | `'1.0.0'`                   | Application version, shown in `/swagger`                                                  | app.config.ts |
| `NODE_ENV`           | enum    | `'development'`             | Environment: `development`, `production`, `test`                                          | app.config.ts |
| `FLUXSTACK_MODE`     | enum    | `'full-stack'`              | Runtime mode: `full-stack`, `backend-only`, `frontend-only`                               | app.config.ts |
| `TRUST_PROXY`        | boolean or number | `false`                     | How many proxies of yours are in front (`true` = 1). The client IP is counted from the right of `X-Forwarded-For`, since the client can write the left side (`APP_TRUST_PROXY` is the old name and still works) | env only      |

## Server

| Variable                 | Type    | Default       | Description                                                      | Config File      |
| ------------------------ | ------- | ------------- | ---------------------------------------------------------------- | ---------------- |
| `PORT`                   | number  | `3000`        | Server port (1-65535)                                            | server.config.ts |
| `HOST`                   | string  | `'localhost'` | Server host in development. Production listens on all interfaces | server.config.ts |
| `ENABLE_REQUEST_LOGGING` | boolean | `true`        | Enable request logging                                           | server.config.ts |
| `SHOW_SERVER_BANNER`     | boolean | `true`        | Show startup banner                                              | server.config.ts |

## Security Headers

Sent on every answer: pages, API and files. In development only `X-Frame-Options` applies.

| Variable                 | Type   | Default                      | Description | Config File |
| ------------------------ | ------ | ---------------------------- | ----------- | ----------- |
| `SECURITY_HSTS_MAX_AGE`  | number | `15552000` (180 days)        | `Strict-Transport-Security`, in seconds. Production and HTTPS visits only (behind a proxy, set `TRUST_PROXY`). `0` does not send it. Browsers do not forget it before the time is over: start low if something at the same address is still served without HTTPS | security.config.ts |
| `SECURITY_COOP`          | enum   | `same-origin-allow-popups`   | `Cross-Origin-Opener-Policy`, production only. `same-origin` breaks login by popup. `off` does not send it | security.config.ts |
| `SECURITY_FRAME_OPTIONS` | enum   | `DENY`                       | `X-Frame-Options`: who may show the site in an `<iframe>`. `SAMEORIGIN` for itself, `off` for anyone | security.config.ts |
| `SECURITY_CSP`           | string | empty (not sent)             | `Content-Security-Policy` of the pages, production only. `padrao` sends the [ready one](../resources/deploy.md#content-security-policy); any other text goes as it is | security.config.ts |
| `SECURITY_CSP_REPORT_ONLY` | boolean | `false`                   | Sends it as `Content-Security-Policy-Report-Only`: nothing is blocked, the browser console shows what would be | security.config.ts |

## CORS

| Variable           | Type    | Default                                              | Description                        | Config File      |
| ------------------ | ------- | ---------------------------------------------------- | ---------------------------------- | ---------------- |
| `CORS_ORIGINS`     | array   | `['http://localhost:3000', 'http://localhost:5173']` | Allowed origins (comma-separated)  | server.config.ts |
| `CORS_METHODS`     | array   | `['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']`        | Allowed HTTP methods               | server.config.ts |
| `CORS_HEADERS`     | array   | `['Content-Type', 'Authorization']`                  | Allowed headers                    | server.config.ts |
| `CORS_CREDENTIALS` | boolean | `false`                                              | Allow credentials                  | server.config.ts |
| `CORS_MAX_AGE`     | number  | `86400`                                              | Preflight cache duration (seconds) | server.config.ts |

## In the Browser

Only variables that start with `VITE_` reach browser code: `import.meta.env.VITE_MAPS_KEY`. The value is written into the
JavaScript by `bun run build`, so changing it needs a new build, and anyone can read it: never put a secret there.

## Database

| Variable      | Type   | Default             | Description                                                                                              | Config File        |
| ------------- | ------ | ------------------- | -------------------------------------------------------------------------------------------------------- | ------------------ |
| `SQLITE_FILE` | string | `'data/app.sqlite'` | File of the projects created with `--db sqlite`, relative to where the server starts. In memory in tests | database.config.ts |

## Client (Vite)

| Variable                 | Type    | Default         | Description                                  | Config File      |
| ------------------------ | ------- | --------------- | -------------------------------------------- | ---------------- |
| `VITE_PORT`              | number  | `5173`          | Vite dev server port                         | client.config.ts |
| `VITE_HOST`              | string  | `'localhost'`   | Vite dev server host                         | client.config.ts |
| `VITE_STRICT_PORT`       | boolean | `true`          | Fail if port unavailable                     | client.config.ts |
| `VITE_OPEN`              | boolean | `false`         | Auto-open browser                            | client.config.ts |
| `ENABLE_VITE_PROXY_LOGS` | boolean | `false`         | Enable proxy logging                         | client.config.ts |
| `VITE_LOG_LEVEL`         | enum    | `undefined`     | Log level: `error`, `warn`, `info`, `silent` | client.config.ts |
| `VITE_ALLOWED_HOSTS`     | array   | `['localhost']` | Host names the dev server accepts            | client.config.ts |
| `VITE_CACHE_DIR`         | string  | -               | Vite cache folder (parallel dev servers)     | vite.config.ts   |

## Client Build

With RSC (default), pages are built to `app/client/dist`; `CLIENT_OUTDIR` applies to SPA mode (`RSC_ENABLED=false`).

| Variable                    | Type    | Default                       | Description                   | Config File      |
| --------------------------- | ------- | ----------------------------- | ----------------------------- | ---------------- |
| `CLIENT_OUTDIR`             | string  | `'dist/client'`               | Client build output directory | client.config.ts |
| `CLIENT_SOURCEMAPS`         | boolean | `true` (dev) / `false` (prod) | Generate source maps          | client.config.ts |
| `CLIENT_MINIFY`             | boolean | `false` (dev) / `true` (prod) | Minify output                 | client.config.ts |
| `CLIENT_TARGET`             | string  | `'esnext'`                    | Build target                  | client.config.ts |
| `CLIENT_ASSETS_DIR`         | string  | `'assets'`                    | Assets directory name         | client.config.ts |
| `CLIENT_CSS_CODE_SPLIT`     | boolean | `true`                        | Split CSS into chunks         | client.config.ts |
| `CLIENT_CHUNK_SIZE_WARNING` | number  | `500`                         | Chunk size warning limit (KB) | client.config.ts |
| `CLIENT_EMPTY_OUTDIR`       | boolean | `true`                        | Empty output dir before build | client.config.ts |

## Build

| Variable            | Type    | Default                          | Description                             | Config File     |
| ------------------- | ------- | -------------------------------- | --------------------------------------- | --------------- |
| `BUILD_TARGET`      | enum    | `'bun'`                          | Build target: `bun`, `node`, `docker`   | build.config.ts |
| `BUILD_OUT_DIR`     | string  | `'dist'`                         | Build output directory                  | build.config.ts |
| `BUILD_SOURCE_MAPS` | boolean | `true` (dev) / `false` (prod)    | Generate source maps                    | build.config.ts |
| `BUILD_MODE`        | enum    | `'development'` / `'production'` | Mode passed to the build hooks          | build.config.ts |
| `BUILD_EXTERNAL`    | array   | `[]`                             | External dependencies (comma-separated) | build.config.ts |
| `BUILD_OPTIMIZE`    | boolean | `true`                           | Run the optimizer after the bundle      | build.config.ts |

## Build Optimization

| Variable                | Type    | Default                       | Description                                     | Config File     |
| ----------------------- | ------- | ----------------------------- | ----------------------------------------------- | --------------- |
| `BUILD_COMPRESS`        | boolean | `false` (dev) / `true` (prod) | Write `.br` and `.gz` next to each client file  | build.config.ts |
| `BUILD_TYPE_CHECK`      | boolean | `true`                        | `bun run build` fails on type errors | build.config.ts |
| `TYPED_LINKS`           | boolean | `"fluxstack": { "typedLinks": true }` in `package.json` (written in new projects), else `false` | Link to a page that does not exist is a type error ([guide](../reference/routing.md#links-conferidos-pelo-typescript)) | build.config.ts |
| `SECURITY_CHECK`        | boolean | `true`                        | Once a day, `dev` and `build` report known vulnerabilities in the dependencies. Off when `CI` is set | build.config.ts |
| `BUILD_CLEAN`           | boolean | `true`                        | Delete the output directory before a full build | build.config.ts |
| `BUILD_BUNDLE_ANALYZER` | boolean | `false`                       | Print the total JS size                         | build.config.ts |

The server bundle is not minified.
Unused code and CSS need no option: Vite and Tailwind already leave them out. For images, see `<Image>` in
[Routing](../reference/routing.md).

## Rendering (RSC)

| Variable                      | Type    | Default   | Description                                                    | Config File       |
| ----------------------------- | ------- | --------- | -------------------------------------------------------------- | ----------------- |
| `RSC_ENABLED`                 | boolean | `true`    | Server-rendered pages. `false` = SPA                           | plugins.config.ts |
| `RSC_SITEMAP`                 | boolean | `true`    | Automatic `/sitemap.xml` and `/robots.txt`                     | plugins.config.ts |
| `RSC_PRERENDER`               | boolean | `true`    | Generate pages during `bun run build`                          | plugins.config.ts |
| `RSC_CACHE_ENABLED`           | boolean | `true`    | Page cache (production only)                                   | plugins.config.ts |
| `RSC_CACHE_TTL`               | number  | `60`      | Default cache time (seconds)                                   | plugins.config.ts |
| `RSC_CACHE_SWR`               | number  | `60`      | Seconds an expired page is still served while it is rebuilt    | plugins.config.ts |
| `RSC_CACHE_MAX_ENTRY_BYTES`   | number  | `1000000` | Larger pages are not cached: every visit renders them (logged) | plugins.config.ts |
| `RSC_CACHE_BROWSER_MAX_AGE`   | number  | `0`       | Browser `max-age` (seconds). 0 = revalidate with ETag          | plugins.config.ts |
| `CACHE_MAX_BYTES`             | number  | `33554432` | Estimated bytes each in-memory cache keeps (pages, `cached()`, `@server/cache`); the least recently used leaves. `0` = no limit | cache.config.ts |
| `HTTP_COMPRESSION`            | boolean | `true`    | Send pages, JS, CSS and API answers compressed (production only). `false` leaves it to the proxy | server.config.ts |
| `MAX_REQUEST_BODY_BYTES`      | number  | `10485760` | Largest request body on any route; above it, 413. 1 or more | server.config.ts |
| `SERVER_REUSE_PORT`           | boolean | `false`   | Let several processes share the port (Linux), to [change version without losing requests](../resources/deploy.md#trocar-de-versão). Off, a busy port stops the server from starting | server.config.ts |
| `SERVER_IDLE_TIMEOUT`         | number  | `120`     | Seconds a response may send nothing before the connection is cut (`0` = no limit, max `255`) | server.config.ts |
| `SHUTDOWN_TIMEOUT_MS`         | number  | `8000`    | How long SIGTERM waits for requests in progress (`0` = does not wait). Keep it below Docker's stop timeout (10 s unless changed) | server.config.ts |
| `RSC_ACTIONS_MAX_BODY_BYTES`  | number  | `1048576` | Max Server Action body                                         | plugins.config.ts |
| `RSC_ACTIONS_ALLOWED_ORIGINS` | array   | `[]`      | Public addresses of the site, when the proxy changes `Host`    | plugins.config.ts |
| `RSC_ACTIONS_KEY`             | string  | per build | Key for values captured by Server Actions (32 bytes in base64) | env only          |
| `FLUXSTACK_PAGES_DIR`         | string  | -         | Alternative pages folder (used by tests)                       | env only          |

See [Page & Data Cache](../resources/page-cache.md) and [Server Actions](../resources/server-actions.md).

## Live Components

| Variable              | Type    | Default | Description                                                                                           | Config File       |
| --------------------- | ------- | ------- | ----------------------------------------------------------------------------------------------------- | ----------------- |
| `VITE_LIVE_TRANSPORT` | string  | `sse`   | Browser transport: `sse` (SSE → HTTP), `websocket` (WS → SSE → HTTP), `http` or `auto`                | env only          |
| `LIVE_SSE_ENABLED`    | boolean | `true`  | SSE routes on the server                                                                              | plugins.config.ts |
| `LIVE_HTTP_ENABLED`   | boolean | `true`  | HTTP long-polling routes on the server                                                                | plugins.config.ts |
| `LIVE_STATE_SECRET`   | string  | random  | Signs the state each browser keeps for reconnecting. Without it a new key is drawn at every start and that state is lost. Generate: `openssl rand -base64 32` | env only          |
| `LIVE_API_TOKEN`      | string  | `''`    | Bearer token for `/api/rooms/*` and `/api/live/stats`. Empty = open in development, 403 in production | plugins.config.ts |

### File Uploads

In MB. A component can ask for less with `static upload = { maxSize }`, never for more.

| Variable                      | Type   | Default | Description                                                             | Config File       |
| ----------------------------- | ------ | ------- | ----------------------------------------------------------------------- | ----------------- |
| `LIVE_MESSAGES_PER_SECOND`    | number | `150`   | Messages a second from one connection, with twice that saved up. Above it, `RATE_LIMITED` | plugins.config.ts |
| `LIVE_UPLOAD_MAX_FILE_MB`     | number | `50`    | Size of one file, up to 1024                                             | plugins.config.ts |
| `LIVE_UPLOAD_USER_MB_PER_DAY` | number | `500`   | Total per day of each logged-in user. `0` accepts nothing                | plugins.config.ts |
| `LIVE_UPLOAD_IP_MB_PER_DAY`   | number | `500`   | Total per day of each IP that is not logged in. `0`: only who logs in sends | plugins.config.ts |

## Live Component Logging

| Variable       | Type   | Default     | Description                                                                                             | Config File |
| -------------- | ------ | ----------- | ------------------------------------------------------------------------------------------------------- | ----------- |
| `LIVE_LOGGING` | string | `undefined` | Global live component logs: `true`, `false`, or comma-separated categories (`lifecycle,rooms,messages`) | env only    |

> Per-component logging is controlled via `static logging` on the class. See [Live Logging](../resources/live-logging.md).

## Authentication

| Variable                        | Type   | Default     | Description                                  | Config File    |
| ------------------------------- | ------ | ----------- | -------------------------------------------- | -------------- |
| `AUTH_DEFAULT_GUARD`            | enum   | `'session'` | Auth guard: `session`, `token`               | auth.config.ts |
| `AUTH_REGISTRATION`             | enum   | `'open'`    | `closed`: nobody signs up. The first account comes from `bun run cli make:admin <email>` | auth.config.ts |
| `AUTH_ADMIN_EMAIL`              | string | `''`        | First administrator, created or promoted when the server starts. Remove it after the first login | auth.config.ts |
| `AUTH_ADMIN_PASSWORD`           | string | `''`        | Their password, used only to create the account or to take over one nobody confirmed | auth.config.ts |
| `AUTH_EMAILS_PER_HOUR`          | number | `5`         | "Forgot password" and confirmation messages per hour to one address, each kind. One IP can ask 10x that | auth.config.ts |
| `AUTH_HASH_ALGORITHM`           | enum   | `'bcrypt'`  | Hash algorithm: `bcrypt`, `argon2id`         | auth.config.ts |
| `AUTH_BCRYPT_ROUNDS`            | number | `10`        | Bcrypt cost rounds, 4 to 31                  | auth.config.ts |
| `AUTH_RATE_LIMIT_MAX_ATTEMPTS`  | number | `5`         | Max login attempts before lockout            | auth.config.ts |
| `AUTH_FAILED_LOGINS_PER_HOUR`   | number | `100`       | Failed logins per hour from one IP, any account. Above it, only browsers already used on that account can log in from there | auth.config.ts |
| `AUTH_FAILED_LOGINS_PER_ACCOUNT` | number | `100`      | Failed logins per day on one account, from anywhere. Above it, only browsers the person already used can log in, or "forgot password" | auth.config.ts |
| `AUTH_RATE_LIMIT_DECAY_SECONDS` | number | `60`        | Rate limit window (seconds)                  | auth.config.ts |
| `AUTH_REGISTRATIONS_PER_HOUR`   | number | `20`        | Accounts one IP can create per hour (attempts: 10x). Set `TRUST_PROXY` behind a proxy | auth.config.ts |
| `AUTH_TOKEN_TTL`                | number | `86400`     | Bearer token TTL (seconds, token guard only). `0` = never expires | auth.config.ts |
| `AUTH_MAX_SESSIONS_PER_USER`    | number | `20`        | Open sessions or tokens per user; above it, the oldest one ends. `0` = no limit | auth.config.ts |
| `AUTH_LIVE_CHECK_SECONDS` | number | `60` | Seconds between checks of the login of open Live connections, 1 or more | auth.config.ts |

A number outside its range stops the server from starting.

`DEV_AUTH_ENABLED` (`true`) registers the demo tokens for Live Components. It never applies in production.

## Session

| Variable            | Type    | Default                       | Description                              | Config File       |
| ------------------- | ------- | ----------------------------- | ---------------------------------------- | ----------------- |
| `SESSION_COOKIE`    | string  | `'fluxstack_session'`         | Session cookie name                      | session.config.ts |
| `SESSION_LIFETIME`  | number  | `7200`                        | Seconds without using the site until the session ends; each use starts it again | session.config.ts |
| `SESSION_MAX_LIFETIME` | number | `604800`                    | Seconds from the login until it ends even in use (7 days) | session.config.ts |
| `SESSION_HTTP_ONLY` | boolean | `true`                        | HttpOnly cookie flag                     | session.config.ts |
| `SESSION_SECURE`    | boolean | `false` (dev) / `true` (prod) | Secure cookie flag (HTTPS only)          | session.config.ts |
| `SESSION_SAME_SITE` | enum    | `'lax'`                       | SameSite policy: `lax`, `strict`, `none` | session.config.ts |
| `SESSION_PATH`      | string  | `'/'`                         | Cookie path                              | session.config.ts |
| `SESSION_DOMAIN`    | string  | `''`                          | Cookie domain (empty = current host)     | session.config.ts |

## Logging

| Variable           | Type    | Default                 | Description                                 | Config File      |
| ------------------ | ------- | ----------------------- | ------------------------------------------- | ---------------- |
| `LOG_LEVEL`        | enum    | `'info'`                | Log level: `debug`, `info`, `warn`, `error` | logger.config.ts |
| `LOG_FORMAT`       | enum    | `'pretty'`              | `pretty`, or `json`: one JSON line per record | logger.config.ts |
| `LOG_DATE_FORMAT`  | string  | `'YYYY-MM-DD HH:mm:ss'` | Date format string                          | logger.config.ts |
| `LOG_OBJECT_DEPTH` | number  | `4`                     | Object inspection depth                     | logger.config.ts |
| `LOG_TO_FILE`      | boolean | `false`                 | Enable file logging                         | logger.config.ts |
| `LOG_MAX_SIZE`     | string  | `'20m'`                 | Max log file size                           | logger.config.ts |
| `LOG_MAX_FILES`    | string  | `'14d'`                 | Max log file retention                      | logger.config.ts |
| `LOG_COLORS`       | boolean | `true`                  | Enable colored output                       | logger.config.ts |

## Monitoring and Background Jobs

| Variable             | Type   | Default                   | Description                                                                                    | Config File          |
| -------------------- | ------ | ------------------------- | ---------------------------------------------------------------------------------------------- | -------------------- |
| `MONITORING_TOKEN`   | string | `''`                      | Bearer token for `/api/metrics` and `/api/jobs`. Empty = open in development, 403 in production | monitoring.config.ts |
| `SLOW_REQUEST_MS`    | number | `1000` (prod) / `0` (dev) | Routes, pages and Live actions slower than this are logged, once a minute each. `0` = off      | monitoring.config.ts |
| `JOBS_CONCURRENCY`   | number | `5`                       | Background jobs running at the same time                                                       | jobs.config.ts       |
| `JOBS_RETRY_SECONDS` | number | `10`                      | Wait before the second attempt; each next one waits 4 times longer, up to 1 hour               | jobs.config.ts       |

Guides: [background jobs](../resources/background-jobs.md), [monitoring](../resources/monitoring.md).

## Plugins

Plugins are registered with `.use()` in `app/server/index.ts`. There is no auto-discovery.

| Variable                        | Type    | Default | Description                                                                          | Config File       |
| ------------------------------- | ------- | ------- | ------------------------------------------------------------------------------------ | ----------------- |
| `PLUGINS_ALLOWED`               | array   | `[]`    | Names of the npm plugins (`@scope/...`, `fluxstack-plugin-*`) that may be registered | plugins.config.ts |
| `PLUGINS_ENFORCE_NPM_WHITELIST` | boolean | `true`  | `false` accepts every plugin passed to `.use()`                                      | plugins.config.ts |

### CSRF plugin

| Variable             | Type    | Default                                                                    | Description                |
| -------------------- | ------- | -------------------------------------------------------------------------- | -------------------------- |
| `CSRF_ENABLED`       | boolean | `true`                                                                     | Enable the protection      |
| `CSRF_COOKIE_NAME`   | string  | `'XSRF-TOKEN'`                                                             | Token cookie               |
| `CSRF_HEADER_NAME`   | string  | `'X-CSRF-Token'`                                                           | Header checked on writes. `X-CSRF-Token`, which the browser sends, keeps working |
| `CSRF_TOKEN_LENGTH`  | number  | `32`                                                                       | Token length (bytes)       |
| `CSRF_SAFE_METHODS`  | array   | `['GET', 'HEAD', 'OPTIONS']`                                               | Methods that need no token |
| `CSRF_EXCLUDE_PATHS` | array   | `/api/health`, `/api/auth/info`, `/swagger` and the Live send/close routes | Paths that need no token   |
| `CSRF_SAME_SITE`     | enum    | `'strict'`                                                                 | Cookie SameSite            |
| `CSRF_SECURE`        | boolean | On when the visit comes over HTTPS                                         | Cookie only over HTTPS     |
| `CSRF_PATH`          | string  | `'/'`                                                                      | Cookie path                |
| `CSRF_SIGNED`        | boolean | `false`                                                                    | Sign the token             |
| `CSRF_SECRET`        | string  | `''`                                                                       | Signing secret             |

Pages and `GET /api/__csrf` write the same cookie (`@core/utils/csrf-cookie.ts`). Behind a TLS proxy, set
`TRUST_PROXY=true`: `X-Forwarded-Proto: https` then turns `Secure` on. The signed mode needs nothing else in the app.

## Swagger

| Variable                   | Type    | Default           | Description                   | Config File       |
| -------------------------- | ------- | ----------------- | ----------------------------- | ----------------- |
| `SWAGGER_ENABLED`          | boolean | `true` in dev, `false` in production | Enable `/swagger`. The screen (Swagger UI) comes from your server, no CDN | plugins.config.ts |
| `SWAGGER_TITLE`            | string  | `'FluxStack API'` | API documentation title       | plugins.config.ts |
| `SWAGGER_VERSION`          | string  | `APP_VERSION`     | API version                   | plugins.config.ts |
| `SWAGGER_DESCRIPTION`      | string  | `''`              | API description               | plugins.config.ts |
| `SWAGGER_PATH`             | string  | `'/swagger'`      | Swagger UI path               | plugins.config.ts |
| `SWAGGER_EXCLUDE_PATHS`    | array   | `[]`              | Paths to exclude from docs    | plugins.config.ts |
| `SWAGGER_SERVERS`          | string  | `''`              | `url\|name,url\|name`         | plugins.config.ts |
| `SWAGGER_PERSIST_AUTH`     | boolean | `true`            | Persist authorization         | plugins.config.ts |
| `SWAGGER_DISPLAY_DURATION` | boolean | `true`            | Display request duration      | plugins.config.ts |
| `SWAGGER_ENABLE_FILTER`    | boolean | `true`            | Enable endpoint filter        | plugins.config.ts |
| `SWAGGER_SHOW_EXTENSIONS`  | boolean | `true`            | Show extensions               | plugins.config.ts |
| `SWAGGER_TRY_IT_OUT`       | boolean | `true`            | Enable "Try it out"           | plugins.config.ts |
| `SWAGGER_AUTH_ENABLED`     | boolean | `false`           | Enable basic auth for Swagger | plugins.config.ts |
| `SWAGGER_AUTH_USERNAME`    | string  | `'admin'`         | Swagger auth username         | plugins.config.ts |
| `SWAGGER_AUTH_PASSWORD`    | string  | `''`              | Swagger auth password. The server does not start with auth enabled and no password | plugins.config.ts |

## Static Files

| Variable                | Type    | Default     | Description                 | Config File       |
| ----------------------- | ------- | ----------- | --------------------------- | ----------------- |
| `STATIC_FILES_ENABLED`  | boolean | `true`      | Enable static file serving  | plugins.config.ts |
| `STATIC_PUBLIC_DIR`     | string  | `'public'`  | Public files directory      | plugins.config.ts |
| `PRIVATE_UPLOADS_DIR`   | string  | `'data/private'` | Files from `savePrivateUpload`, which only a route of yours gives out | plugins.config.ts |
| `STATIC_UPLOADS_DIR`    | string  | `'uploads'` | Uploads directory. In tests, a temporary one, deleted at the end | plugins.config.ts |
| `STATIC_CACHE_MAX_AGE`  | number  | `31536000`  | Cache max age (seconds)     | plugins.config.ts |
| `STATIC_ENABLE_UPLOADS` | boolean | `true`      | Enable uploads serving      | plugins.config.ts |
| `STATIC_ENABLE_PUBLIC`  | boolean | `true`      | Enable public files serving | plugins.config.ts |

## Vite Plugin

| Variable              | Type    | Default                | Description                      | Config File       |
| --------------------- | ------- | ---------------------- | -------------------------------- | ----------------- |
| `VITE_PLUGIN_ENABLED` | boolean | `true`                 | Enable Vite plugin               | plugins.config.ts |
| `VITE_EXCLUDE_PATHS`  | array   | `['/api', '/swagger']` | Paths to exclude from Vite proxy. Your Elysia routes are never sent to Vite | plugins.config.ts |

## Postgres

| Variable            | Type   | Default | Description                                                                                                    | Config File        |
| ------------------- | ------ | ------- | -------------------------------------------------------------------------------------------------------------- | ------------------ |
| `DATABASE_URL`      | string | `''`    | Address of the Postgres of the projects created with `--db postgres` (`postgres://user:password@host:5432/db`); without it the server does not start. In other projects nothing opens it: it is yours, in `databaseConfig.url`. See [Database](../resources/database.md) | database.config.ts |
| `DATABASE_POOL_MAX` | number | `10`    | Connections each server process may open with `--db postgres`                                                    | database.config.ts |

## Removed Variables

These were accepted and did nothing (`JWT_SECRET` and `APP_SESSION_SECRET` were even required in production, and nothing
signed anything with them). If one of them is still set, the server says so when it starts, unless your code
in `config/`, `app/` or `plugins/` mentions it. To keep using a name, declare it in a config file of yours:
`config.string('MAIL_HOST')`.

| Removed in | Variables |
| ---------- | --------- |
| 1.26.0     | `API_PREFIX` (the routes are always under `/api`), `APP_DESCRIPTION`, `APP_SESSION_SECRET`, `BUILD_MINIFY`, `BUILD_OPTIMIZE_IMAGES`, `BUILD_REMOVE_UNUSED_CSS`, `BUILD_SPLIT_CHUNKS`, `BUILD_TREESHAKE`, `DATABASE_CONNECTION_TIMEOUT`, `DATABASE_PROVIDER`, `DATABASE_SSL`, `FLUXSTACK_PLUGINS_DISABLED`, `FLUXSTACK_PLUGINS_ENABLED`, `JWT_AUDIENCE`, `JWT_EXPIRES_IN`, `JWT_ISSUER`, `JWT_SECRET`, `LOGGER_PLUGIN_ENABLED`, `LOG_STACK_TRACE`, `LOG_TRANSPORTS`, `MAIL_*`, `REDIS_ENABLED`, `REDIS_URL`, `STORAGE_*` |

## Validation Rules

### Port Numbers

- Must be between 1 and 65535
- Validated on startup

## Type Casting

### String to Number

```bash
PORT=3000  # → 3000 (number)
```

### String to Boolean

```bash
ENABLE_FEATURE=true   # → true
ENABLE_FEATURE=1      # → true
ENABLE_FEATURE=yes    # → true
ENABLE_FEATURE=on     # → true
ENABLE_FEATURE=false  # → false (also 0, no, off)
ENABLE_FEATURE=maybe  # → error on boot
```

### String to Array

```bash
CORS_ORIGINS=http://localhost:3000,http://localhost:5173
# → ['http://localhost:3000', 'http://localhost:5173']
```

### String to Object

```bash
METADATA='{"key":"value"}'  # → { key: "value" }
```

## Related

- [Declarative System](./declarative-system.md) - Config schema and validation
- [Runtime Reload](./runtime-reload.md) - Reloadable configuration
