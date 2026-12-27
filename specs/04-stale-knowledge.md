# 04 — Textos que contradizem o código

Divergências que **ainda existem** em 2026-12-27 (v1.23.0). `LLMD/` e as demais specs foram conferidas com o código e não
têm entradas aqui. Ao corrigir um item, apague a linha.

## A. Neste repositório

| Onde                                    | Afirma                                                       | Realidade                                                                       |
| --------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `.env.example`                          | `BUILD_OUTDIR`                                               | A config lê `BUILD_OUT_DIR`                                                     |
| `.env.example`                          | `BACKEND_PORT`, `FRONTEND_PORT`, `VITE_API_URL`, `FLUXSTACK_APP_VERSION` | Ninguém lê; portas são `PORT` e `VITE_PORT`                         |
| `config/system/swagger.config.ts`       | Pedido com `Authorization: Bearer` não precisa do token CSRF | Só quando não leva cookie                                                       |
| `core/cli/commands/plugin-{add,list}.ts` | Liga `PLUGINS_DISCOVER_NPM` e o plugin é carregado sozinho  | Sem efeito; registre com `.use()` (spec 03)                                     |
| `core/cli/generators/plugin.ts`         | `onServerStart` roda depois de abrir a porta                 | Roda antes                                                                      |
| `public/README.md`                      | `public/logo.png` sai em `/api/static/images/logo.png`       | Sai em `/api/static/logo.png`                                                   |

## B. `.ai-notes/` (fora do repositório)

As notas de março em `.ai-notes/docs/` têm um aviso no topo, mas o próprio aviso envelheceu:

| Doc                          | Afirma                                          | Realidade                                                        |
| ---------------------------- | ----------------------------------------------- | ---------------------------------------------------------------- |
| `fluxstack-app.md`           | React Router, `LiveUpload`                      | Rotas por arquivo (RSC); `LiveUpload` saiu do app                |
| `fluxstack-live-packages.md` | `@fluxstack/live` 0.10.0                        | 0.11.0, com SSE e HTTP além do WebSocket                         |
| `plugins.md`                 | A whitelist `PLUGINS_ALLOWED` não é conferida   | É conferida no `.use()` (spec 03 1.2)                            |
| `plugins.md`                 | O token CSRF vai no HTML                        | Vai só no cookie `XSRF-TOKEN` (spec 02 1.6)                      |
| `project-overview.md`        | v1.22.1 / live 0.10.0                           | v1.23.0 / 0.11.0                                                 |

`.ai-notes/bugs/2026-04-10-*` lista bugs como abertos; o estado conferido está em
[`fluxstack-live/specs/99-status-bugs-historicos.md`](../../fluxstack-live/specs/99-status-bugs-historicos.md).
