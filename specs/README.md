# Specs — FluxStack (app principal)

> **Como a app FluxStack funciona por dentro**, conferido no código em **2026-12-27**
> (FluxStack **v1.23.0**, `@fluxstack/live` **0.11.0**). Para usar o framework, comece por
> [`../LLMD/INDEX.md`](../LLMD/INDEX.md); aqui está o porquê de cada parte e o que ainda falta.

## Estrutura de uma spec

Cada documento traz: **Conhecimento** (como funciona), **Pontos em aberto** (confirmados no
código), **Ideias de melhoria** e **Arquivos-chave**.
Severidades: 🔴 critical · 🟠 high · 🟡 medium · ⚪ low.

## Índice

| Spec                                           | Cobre                                                                                   |
| ---------------------------------------------- | --------------------------------------------------------------------------------------- |
| [00-overview.md](00-overview.md)               | Stack, versões, modos, bootstrap, estrutura `app/`+`core/`                              |
| [01-backend.md](01-backend.md)                 | Rotas REST, auth (guards/providers), cache, Live Components da app, typed rooms         |
| [02-frontend-rsc.md](02-frontend-rsc.md)       | RSC, rotas por arquivo, navegação, cache de página, Server Actions, páginas do build    |
| [03-plugin-system.md](03-plugin-system.md)     | Plugins: registro, hooks, whitelist, built-ins, CLI                                     |
| [04-stale-knowledge.md](04-stale-knowledge.md) | Textos fora destas pastas que ainda contradizem o código                                |

> O monorepo `fluxstack-live` (Live Components) tem suas próprias specs em
> `../../fluxstack-live/specs/`. Esta pasta cobre a **app** e o **framework interno** (`core/`).

## Verdades de alto nível (validadas no código)

- RSC (`@vitejs/plugin-rsc`, 3 ambientes rsc/ssr/client) é o modo padrão. `RSC_ENABLED=false` troca por uma
  SPA com React Router.
- Plugins são registrados com `framework.use(plugin)` em `app/server/index.ts`. **Não há descoberta
  automática**, e plugin do npm precisa estar em `PLUGINS_ALLOWED`.
- O HTML das páginas fica em cache compartilhado e é igual para todos: dado de usuário nunca entra nele.
- 8 Live Components e 5 typed rooms de exemplo. O transporte padrão é SSE, com queda para HTTP.
- Configuração **declarativa** em `config/system/`, validada no boot. Em produção, segredo ausente ou de
  exemplo impede o servidor de subir.
