# 04 — Textos que contradizem o código

Divergências que **ainda existem** em 2026-12-31 (v1.25.0). `LLMD/` e as demais specs foram conferidas com o código e não
têm entradas aqui. Ao corrigir um item, apague a linha.

## A. Neste repositório

Nenhuma conhecida.

## B. `.ai-notes/` (fora do repositório)

As notas de março em `.ai-notes/docs/` têm um aviso no topo, mas o próprio aviso envelheceu:

| Doc                          | Afirma                                        | Realidade                                         |
| ---------------------------- | --------------------------------------------- | ------------------------------------------------- |
| `fluxstack-app.md`           | React Router, `LiveUpload`                    | Rotas por arquivo (RSC); `LiveUpload` saiu do app |
| `fluxstack-live-packages.md` | `@fluxstack/live` 0.10.0                      | 0.12.2, com SSE e HTTP além do WebSocket          |
| `plugins.md`                 | A whitelist `PLUGINS_ALLOWED` não é conferida | É conferida no `.use()` (spec 03 1.2)             |
| `plugins.md`                 | O token CSRF vai no HTML                      | Vai só no cookie `XSRF-TOKEN` (spec 02 1.6)       |
| `project-overview.md`        | v1.22.1 / live 0.10.0                         | v1.25.0 / 0.12.2                                  |

`.ai-notes/bugs/2026-04-10-*` lista bugs como abertos; o estado conferido está em
[`fluxstack-live/specs/99-status-bugs-historicos.md`](../../fluxstack-live/specs/99-status-bugs-historicos.md).
