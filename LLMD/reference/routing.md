# Routing — file-based (RSC)

> ⚠️ **CORRIGIDO em 2026-06-09.** A versão anterior deste arquivo dizia "React Router v7"
> — isso está **errado** para o FluxStack atual (v1.23.0). O roteamento real é
> **file-based via RSC**. React Router (`App.tsx`/`main.tsx`) é **legado/dead code**
> quando RSC está ligado (o padrão). Fonte de verdade:
> [`../../specs/02-frontend-rsc.md`](../../specs/02-frontend-rsc.md).

## Como funciona (real)

FluxStack usa **roteamento file-based** dirigido por **React Server Components**
(`@vitejs/plugin-rsc`). RSC é o modo padrão: `RSC_ENABLED !== 'false'`
(`vite.config.ts:17`).

- Descoberta: `app/client/src/framework/routes.ts` lê `pages/*.tsx` via `import.meta.glob`.
- Convenção de nomes:
  - `index.tsx` → `/`
  - `about.tsx` → `/about`
  - `[slug].tsx` → `/:slug`
  - `[...rest].tsx` → `/*`
- As rotas viram matchers RegExp com grupos nomeados; o server component recebe `{ params }`.
- Navbar (`RscNav.tsx`) é gerada automaticamente das rotas descobertas.
- Navegação SPA sem reload via `RscLink` → `fetch('<href>.rsc')` + `startTransition`.

## Adicionar uma rota

1. Crie `app/client/src/pages/minha-pagina.tsx` exportando o componente (server por
   padrão; adicione `'use client'` só se precisar de interatividade local/Live).
2. Pronto — a rota `/minha-pagina` é descoberta automaticamente. Não edite `App.tsx`.

## Páginas com Live Components

Envolva com `LivePage` (conexão Live + `ParamsProvider` + isolamento de erro). O HTML já
sai com o estado inicial; no navegador o componente conecta e assume o estado do servidor.

```tsx
// app/client/src/pages/placar.tsx (server component)
import { LivePage } from '../framework/LivePage'
import { Placar } from '../live/Placar'

export default function PlacarPage() {
  return <LivePage title="Placar"><Placar inicial={10} /></LivePage>
}

// app/client/src/live/Placar.tsx
'use client'
export function Placar({ inicial }: { inicial: number }) {
  const placar = Live.use(LivePlacar, { initialState: { pontos: inicial } })
  const mounted = placar.$componentId !== null
  return <button disabled={!mounted} onClick={() => placar.somar()}>{placar.$state.pontos}</button>
}
```

- **O HTML fica em cache e é igual para todos.** `defaultState` e `initialState` são
  públicos: nada de usuário, token ou dado protegido (carregue no `onMount()` do componente).
- **Dado do servidor no HTML:** a página passa props (acima) e o demo usa em `initialState`.
  O valor volta do navegador no mount, então o componente não deve confiar nele.
- **Antes de montar** as actions rejeitam (`NOT_CONNECTED`/`NOT_MOUNTED`): desabilite os
  botões com `$componentId === null`. Campos `$field` já aceitam texto e o enviam ao montar.
- **Valor só do navegador** (sorteio, `localStorage`, relógio) não pode sair no primeiro
  render: use `useSyncExternalStore` com valor vazio no servidor. Exemplo pronto:
  `hooks/useTabName.ts`.
- **Componente que não suporta SSR** (`window` no render): `<LivePage ssr={false}>`, ou
  `<ClientOnly fallback={...}>` só em volta dele. Se um demo quebrar no servidor sem isso,
  ele vira placeholder, o erro vai para o log e o navegador tenta de novo.
- Se o componente client estiver dentro de um server component seu (e não escrito direto em
  `<LivePage>`), a primeira visita após ligar o servidor pode mandar o placeholder antes do
  conteúdo; com JavaScript a tela se completa sozinha.

A conexão é mantida viva por um keep-alive root separado da navegação.

## Modo SPA (sem RSC)

`RSC_ENABLED=false` desliga o RSC. Nesse modo o React Router (`App.tsx`) volta a ser
relevante — mas o caminho suportado/padrão é o RSC file-based acima.
