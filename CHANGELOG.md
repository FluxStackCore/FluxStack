# Changelog

All notable changes to FluxStack will be documented in this file.

## [1.29.0]

O tempo real aguenta rede de verdade: arrastar algo na tela não fica para trás numa conexão lenta.

### Mudanças que pedem atenção ao atualizar

- **Com banco, a fila é ligada em `app/server/background.ts`**, e não em `app/server/index.ts`. O `upgrade` faz a troca; se você mudou a entrada, confira: muda de lugar a linha `jobs.use(new SqliteJobStore())` (ou `PostgresJobStore`) e os dois imports dela. Uma tarefa criada num script, ou num comando do `flux`, ia para a fila da memória e sumia com ele. <!-- upgrade: saber; banco=sqlite,postgres; mudou=app/server/index.ts -->

### Tempo real

- Live 0.16: no SSE, que é o padrão, e no HTTP, o navegador mandava uma mensagem por ida e volta da rede. Agora o que espera vai junto. Arrastando a 60 mensagens por segundo, numa rede com 100 ms de ida e volta, cada uma chega em cerca de 100 ms, e não em 1,5 s.
- Uma action que passou do prazo ainda na fila não é mais enviada depois: quem tentava de novo a executava duas vezes.
- Cada conexão pode mandar 150 mensagens por segundo, e não 50, e `LIVE_MESSAGES_PER_SECOND` muda isso. Arrastar sem parar passava do limite em segundos.
- Guia novo: [guardar a sala no banco](./LLMD/resources/live-rooms.md#saving-the-room-in-the-database), para ela não voltar vazia quando o servidor reinicia.

### Segurança

- Com contas no SQLite, o link de desfazer uma troca de e-mail não vale mais para outra conta. O banco pode dar o número de uma conta apagada à próxima. Vale para os links enviados a partir desta versão.
- Entrar em outra conta sem sair da primeira começa uma sessão nova: a segunda recebia o que a da primeira guardava.

### Contas e arquivos

- **O primeiro administrador de um site no ar:** `AUTH_ADMIN_EMAIL` e `AUTH_ADMIN_PASSWORD` no ambiente. O contêiner não tem a linha de comando, e a saída era um `UPDATE` à mão. [Como usar](./LLMD/resources/account-emails.md#no-contêiner).
- `savePrivateUpload` e `privateUpload`, de `@server/action`: anexo que só sai por uma rota sua, que confere quem pede.
- Arquivo acima do limite num formulário mostra um aviso, e o que foi escrito continua lá. Antes a tela de erro tomava o lugar do formulário. Acima de 10 MB, o aviso fala do tamanho, e não da conexão.
- Dois logins ao mesmo tempo, logo depois de mudar `AUTH_BCRYPT_ROUNDS`, valem os dois.

### Tarefas em segundo plano

- Um script que cria tarefas com a fila na memória termina com erro e diz quantas se perderam.
- Desligar no meio da entrega de uma tarefa a devolve à fila, e um banco fora do ar não corta o resto do desligamento.

### Páginas e cache

- Com o Redis ou o disco do cache fora do ar, as páginas saem sem cache, e não com erro 500.
- Uma página grande demais para o cache (1 MB, `RSC_CACHE_MAX_ENTRY_BYTES`) avisa no log. Antes ela só ficava lenta.
- No Windows, gravar no cache em disco não falha mais quando a mesma página está sendo lida.
- Quem fecha a página antes da parte pessoal não conta mais como erro do servidor.

### Desenvolvimento

- O README do projeto novo, o do GitHub e a página no npm levam ao [site](https://fluxstack.marcosbrendon.com), com os guias e as demonstrações.
- Mudar um arquivo do servidor recarrega a página, e agora o que estava digitado nos formulários volta. Senha não é guardada, e recarregar à mão continua limpando tudo.
- `throw new Response(...)` numa rota responde com ela, e não com erro 500.

### Servidor

- `PORT=0` usa uma porta livre, também no `bun run dev`. A que saiu aparece no terminal e em `serverConfig.server.port`. Antes, o servidor não ligava.
- Um plugin pode dizer onde o servidor atende, com `context.listenOn({ hostname, port, orAnyPort })` no `setup`. É o que o `@fluxstack/desktop` usa para o app de janela atender só o próprio computador e não parar por causa de uma porta ocupada. Sem isso, nada muda: em produção, a `PORT`, em todos os endereços da máquina.

## [1.28.0]

O Live Components virou um pacote só: o projeto pede `@fluxstack/live`, e cada parte é uma entrada dele (`@fluxstack/live/react`, `@fluxstack/live/client`). Antes eram quatro pacotes, que podiam ficar em versões diferentes. O `upgrade` troca os imports do seu código.

### Mudanças que pedem atenção ao atualizar

- O `upgrade` troca os nomes antigos nos arquivos de código guardados no Git: `@fluxstack/live-react` vira `@fluxstack/live/react`, e assim com os outros (fluxstack-live#84). Nome montado em partes, ou escrito fora de um arquivo `.ts`, `.tsx`, `.js` ou `.vue`, é com você. <!-- upgrade: saber; usa=@fluxstack/live-,@fluxstack/spatial-room -->
- O `zustand` saiu do projeto novo, que só o tinha por causa do Live. Se o seu código o usa, ele continua no seu `package.json`. <!-- upgrade: saber; usa=zustand -->

### Live Components

- Live 0.15: um pacote só, e o React, o Vue e a página sem framework passam a usar o mesmo motor (#153). Uma correção numa queda de conexão ou numa troca de sala vale para os três.
- Depois de uma queda, a tela volta assim que a conexão volta, sem os 100 ms de espera de antes, e `onRehydrate` roda uma vez por volta, e não duas.
- Vários servidores: `.use(liveComponentsPlugin.with({ cluster, roomPubSub, relayRoomEvents, shareRoomState }))`, com os adaptadores de `@fluxstack/live/redis`, liga as salas e os singletons de um servidor aos dos outros (#178). Sem isso, nada muda, e o Redis só entra no projeto de quem o usa. É experimental: [Vários servidores](./LLMD/resources/several-servers.md).
- Os exemplos de contador e de latência leem a sala depois do `join()`. Antes, com vários servidores, quem chegava via zero.
- Ler `$room('sala:x').state`, um campo dela ou `joined` na tela passa a redesenhá-la quando muda, no React e no Vue. Antes o valor chegava, e a tela ficava com o antigo.
- Um singleton que entra numa sala fala com todas as pessoas que o usam, e não só com a primeira (fluxstack-live#83).
- `static publicActions` aceita partes espalhadas e `as const` dentro da lista (`[...['abrir'], 'salvar'] as const`): o build parava com um erro que falava de outra coisa (fluxstack-live#85).

### Build

- Um pacote local (`file:`) com um comando dentro não derruba mais o `bun run build` com `Unexpected #!/usr/bin/env node`. Já era assim na 1.27.0.

### Páginas

- Extensão do navegador que mexe no `<html>` ou no `<body>` (LanguageTool, Grammarly) não abre mais a tela de erro do `bun run dev` com "A tela do navegador saiu diferente do HTML do servidor". Uma diferença dentro da página continua aparecendo.

- Os avisos e as telas que vêm com o framework saem no idioma da página: sem conexão, site atualizado, envio sem resposta, erro, 404 e as recusas de uma Server Action. Antes eram sempre em português. Com a página em português, nada muda; nos outros idiomas, saem em inglês. Os textos das telas de login e dos exemplos são do seu projeto e continuam como estão.

### `upgrade`

- Com o Live num pacote só, os antigos saem do `package.json`, também os que você acrescentou (`@fluxstack/live-redis`). A troca dos imports é um commit à parte, e o `--dry-run` lista os arquivos.

## [1.27.0]

O framework saiu de dentro do projeto: agora é o pacote `fluxstack`, em `node_modules`, e uma correção chega com `bun update fluxstack`, sem mexer em nenhum arquivo seu (#116). Projeto novo nasce sem a pasta `core/`, e o `upgrade` leva os que já existem. O build ficou mais rápido, e saiu o que a 1.26.0 avisou que sairia.

### Mudanças que pedem atenção ao atualizar

- Use o Bun 1.4 ou mais novo (`bun upgrade`), também no servidor e no CI. Os guias diziam 1.2, mas o `bun run build` já falhava antes do 1.4, na 1.26.0 também, com um erro que culpava a página. Agora `dev` e `build` dizem isso ao começar. <!-- upgrade: saber -->
- Se o seu `.env.production` está no Git, tire-o de lá (`git rm --cached .env.production`) e troque os segredos que ele tinha: os guias de publicação mandam guardar os segredos nesse arquivo, e o `.gitignore` do projeto só ignorava o `.env` e os `.env.*.local`. Agora ignora todo `.env.*`, menos o `.env.example`. <!-- upgrade: precisa; tem=.env.production -->
- Se o seu código importa `core/server/live/auto-generated-components` ou `auto-generated-rooms`, troque por `loadLiveLists()`, de `@core/server/live/registry`: os dois arquivos saíram de `core/` (#116). O `bunx tsc` acusa o import. <!-- upgrade: precisa; usa=auto-generated-components,auto-generated-rooms -->
- Se um script seu monta o servidor por conta própria (`bun build app/server/index.ts`), passe a usar `bun run build`, ou entre pelo `.fluxstack/index.ts` que ele escreve: é essa entrada que leva os Live Components e as salas para dentro do pacote (#116). Montado do jeito antigo, o servidor não liga: para com uma mensagem que diz isso. <!-- upgrade: saber; usa=Bun.build(,bun build -->
- Se você pôs um plugin no `vite.config.ts`, saiba que o `bun run build` passou a rodar o Vite no Bun também em máquina com Node.js instalado, como o `dev` e o Docker já faziam (#116). Um plugin que só funciona no Node.js falha no build. <!-- upgrade: saber; mudou=vite.config.ts -->
- Se você mudou o `vite.config.ts` e chama o Vite de outra pasta (`vite build --config ../../vite.config.ts`), troque nele `fluxstackVitePlugins()` por `fluxstackVitePlugins(import.meta.dirname)` (#116). Sem isso, o Vite chamado de fora da pasta do projeto para com um erro que diz o mesmo; o `bun run dev` e o `bun run build` funcionam das duas formas. <!-- upgrade: saber; mudou=vite.config.ts -->
- Se o seu `config/index.ts` exporta uma parte da configuração do framework de um arquivo seu (`export const pluginsConfig = { ...base, swaggerEnabled: false }`, por exemplo), ponha o valor no `.env`: o framework não lê mais de `@config`, e a troca passa a valer só para o código que importa de lá (#116). Nada falha quando isso acontece; o `upgrade` lista, no fim, cada parte trocada e o arquivo de onde ela vem. <!-- upgrade: nunca -->
- Se você mudou um arquivo de `app/client/src/framework/`, fora `LivePage.tsx` e `LiveShell.tsx`, que continuam seus, leve a mudança para o `_layout.tsx`, o `_error.tsx`, o `_not-found.tsx` ou uma opção do `vite.config.ts`: o código dessa pasta mudou para `core/client/framework/`, que vem com o framework, e ali ficou uma linha por arquivo, que aponta para lá (#116). Num conflito do `upgrade`, fique com o arquivo novo (`git checkout --theirs -- <arquivo>`). Se você mudou um que saiu da pasta (`router.ts`, `RscRoot.tsx`), o Git pode ter levado a mudança para `core/client/framework/`, sem conflito: não conte com ela ali, porque essa pasta é do framework. <!-- upgrade: precisa; frases=3; mudou=src/framework/ClientOnly.,src/framework/Image.,src/framework/KeepTyped.,src/framework/LanguageLink.,src/framework/LiveConnection.,src/framework/PersonalPart.,src/framework/RscLink.,src/framework/RscRoot.,src/framework/Script.,src/framework/address.,src/framework/boundaries.,src/framework/call-action.,src/framework/control-flow.,src/framework/entry.,src/framework/i18n.,src/framework/liveTransport.,src/framework/metadata.,src/framework/navigation.,src/framework/nearby.,src/framework/new-version.,src/framework/notice.,src/framework/params.,src/framework/params-context.,src/framework/payload.,src/framework/personal.,src/framework/prefetch.,src/framework/prerender.,src/framework/render-route.,src/framework/route-table.,src/framework/router.,src/framework/routes.,src/framework/run-action.,src/framework/scroll.,src/framework/translate.,src/framework/version.,src/framework/visible-links. -->
- Se o seu código importa um arquivo interno de `framework/` (`boundaries`, `call-action`, `nearby`, `payload`, `PersonalPart`, `prefetch`, `prerender`, `render-route`, `route-table`, `router`, `RscRoot`, `run-action`, `scroll`, `visible-links`), troque o começo do import por `@core/client/framework/` (#116). Os que os guias citam (`RscLink`, `address`, `navigation`, `routes`, `Image`...) continuam em `../framework/`. O `bunx tsc` acusa o import. <!-- upgrade: precisa; usa=./framework/boundaries,./framework/call-action,./framework/nearby,./framework/payload,./framework/PersonalPart,./framework/prefetch,./framework/prerender,./framework/render-route,./framework/route-table,./framework/router,./framework/RscRoot,./framework/run-action,./framework/scroll,./framework/visible-links,src/framework/boundaries,src/framework/call-action,src/framework/nearby,src/framework/payload,src/framework/PersonalPart,src/framework/prefetch,src/framework/prerender,src/framework/render-route,src/framework/route-table,src/framework/router,src/framework/RscRoot,src/framework/run-action,src/framework/scroll,src/framework/visible-links -->
- Se o `upgrade` apontar conflito no `vite.config.ts`, fique com a linha nova do plugin do RSC, `.default(rscOptions())`, sem `entries`, `clientChunks` nem `optimizeDeps.entries`: os arquivos para que eles apontavam saíram do projeto, e com a parte antiga o build falha (#116). Para mudar uma opção, `.default({ ...rscOptions(), suaOpcao })`. <!-- upgrade: saber; mudou=vite.config.ts -->
- Teste seu que troca `@config` por um dublê (`mock.module('@config', ...)` ou `vi.mock`) para mudar o que o framework lê: troque `@core/config/system/index`, que é de onde ele lê agora; e o dublê de `@config/system/<parte>.config` vira o de `@core/config/system/<parte>.config` (#116). Para o seu código, o dublê de `@config` continua valendo. <!-- upgrade: precisa; usa=mock.module('@config,mock.module("@config,vi.mock('@config,vi.mock("@config -->
- Troque `make:component` por `make:live` nos seus scripts: o nome antigo saiu, como a 1.26.0 avisava, e quem o chama recebe "make:component saiu na 1.27.0: use make:live" (#173). O script `make:component` sai do `package.json` do projeto; os seus, que o chamam, continuam lá, e o `upgrade` lista cada um no fim, com a linha e como ele fica. <!-- upgrade: precisa; script=make:component; usa=make:component -->
- Plugin que manda código para o navegador como texto (`context.clientHooks.register`) deixou de funcionar, como a 1.26.0 avisava: o código não chega mais ao navegador, e o servidor diz ao ligar qual plugin é (#173). Passe esse código para um módulo do plugin, importado pelo projeto ([guia](./LLMD/resources/plugins-external.md#browser-code)). O servidor liga do mesmo jeito: a chamada continua aceita, só não manda nada, e o `upgrade` lista no fim cada uma que achar em `plugins/`, `app/` e `config/`, com o arquivo e a linha. Saíram junto a rota `/api/__plugins/client-hooks`, `app/client/src/lib/plugin-hooks.ts` e o `pluginClientHooks` de `core/server`: se o seu código importa um deles, o `bunx tsc` acusa. `@fluxstack/plugin-csrf-protection` e `@fluxstack/plugin-crypto-auth` seguem funcionando, em todas as versões publicadas: o de CSRF ainda registra o texto dele, para os frameworks antigos, e aqui é ignorado sem aviso. <!-- upgrade: precisa; frases=2; lista=clientHooks.register; usa=pluginClientHooks,plugin-hooks,__plugins/client-hooks -->
- Confira os Live Components seus que pedem a permissão `users.delete` ou `chat.admin`: as contas de papel `admin` que entram pelo site passam a tê-las, e antes eram recusadas (#176). Para mudar, edite `ROLE_PERMISSIONS` em `app/server/auth/live.ts`, ou declare `getPermissions()` na conta. <!-- upgrade: saber; usa=users.delete,chat.admin -->
- Quem comparava o texto do erro de configuração (`Configuration validation failed`, `Field 'x' is required: set X`, `must be one of:`, `expected a number`, ou `[redacted]` no lugar de um segredo) deve comparar `error.code === 'CONFIG_INVALID'` e o `code` de cada item de `error.errors` (`REQUIRED`, `INVALID_TYPE`, `NOT_ALLOWED`, `VALIDATION_FAILED`, `TRANSFORM_FAILED`): no `@fluxstack/config` seguinte ao 1.1.0 o texto é em português e o segredo sai como `[oculto]` (#174). Os códigos existem só nele; com o 1.1.0 instalado, nada muda. <!-- upgrade: saber; usa=Configuration validation failed,ConfigValidationError,is required: set,is required but not provided,must be one of:,expected a number,expected a boolean,expected a JSON object,[redacted],Missing required environment variables -->
- Se uma tela sua usa um web worker que importa código do servidor (`app/server/`, `config/`), ou se ela (com `new URL('<arquivo>', import.meta.url)`), um CSS (com `url(...)`) ou o `index.html` aponta um arquivo de lá ou o `.env`, o `bun run build` passa a parar com "Código do servidor no navegador": antes esse código ia para o site, sem aviso. Se o site já foi publicado assim, troque os segredos que estavam escritos nesses arquivos. <!-- upgrade: acusa -->
- Se o seu servidor recebe só a pasta `dist/` e roda `bun index.js`, sem Docker, rode antes `bun install --production` dentro dela. Sem isso, o servidor liga e avisa no log os pacotes que faltam, e `/api/ready` passa a responder 503: algumas páginas, como `/entrar`, podiam responder 500 com ele dizendo que estava tudo pronto. As imagens do Docker e o `bun run start` na pasta do projeto não mudam. <!-- upgrade: saber -->
- Se você mudou um arquivo de `core/`, leve a mudança para um plugin, uma opção do `.env` ou `pages/_layout.tsx` e `pages/_error.tsx`: a pasta sai do projeto, e o framework passa a vir do pacote `fluxstack` (#116). O `upgrade` mostra cada arquivo desses como conflito, com o comando que lista o que você tinha mudado e o `git rm` que os apaga. Se nada disso servir, `bun patch fluxstack` guarda a mudança em `patches/` e a refaz a cada instalação, mas só na versão em que foi feita: enquanto ela existir, o `bun update fluxstack` não sai dessa versão, e numa versão nova é preciso refazê-la ([como](./LLMD/patterns/anti-patterns.md#never-modify-the-framework-in-node_modules)). O `upgrade` lembra disso e dá os comandos. No seu código (`app/`, `config/`, `plugins/`), `@core/...` continua valendo. <!-- upgrade: precisa; mudou=core/ -->
- Script ou arquivo seu que chama um arquivo de `core/` pelo caminho (`bun run core/cli/index.ts`, `import '../core/...'`) deve usar `bun run cli` ou `@core/...` (#116). Os scripts do `package.json` do modelo já vêm trocados; os seus, e as linhas que citam `core/` no CI, na imagem e no código, o `upgrade` lista no fim, com o que pôr no lugar. <!-- upgrade: precisa; script=core/; usa=../core/,core/cli/index.ts -->
- Se você mudou um valor padrão ou acrescentou um campo num arquivo de `config/system/`, leve a mudança para o `.env` (o valor) ou para um `config/<nome>.config.ts` seu (o campo): os campos da configuração do framework passaram a morar no pacote `fluxstack` (`@core/config/system/`), e cada arquivo de `config/system/` ficou só com as linhas que apontam para lá (#116). O `upgrade` mostra o arquivo como conflito, diz para ficar com o novo e dá o comando que lista o que você tinha mudado; se você ficar com o antigo, ele avisa no fim, porque o framework não lê mais dele. `config/system/swagger.config.ts` continua seu. <!-- upgrade: precisa; mudou=config/system/app.config,config/system/auth.config,config/system/build.config,config/system/cache.config,config/system/client.config,config/system/csrf.config,config/system/database.config,config/system/fluxstack.config,config/system/jobs.config,config/system/logger.config,config/system/monitoring.config,config/system/plugins.config,config/system/security.config,config/system/server.config,config/system/session.config -->
- Se o `upgrade` apontar conflito em `app/server/index.ts`, troque só a linha `.use(swaggerPlugin)` pela nova, `.use(swaggerPlugin.with({ intro, tags, securitySchemes }))`, com o `import` de `@config/system/swagger.config` que vem com ela, e mantenha os seus outros `.use(...)`: os textos de `/swagger` passaram a chegar ao plugin por essa opção (#116). Com `.use(swaggerPlugin)` a documentação continua abrindo, mas sem a introdução, sem a explicação dos grupos e sem as formas de login; o `upgrade` lembra disso ao mostrar esse conflito, que só aparece para quem mudou a própria linha, e avisa no fim se um plugin seu saiu do arquivo. <!-- upgrade: nunca -->

### Framework

- As listas de Live Components e de salas, que o dev e o build geram, saíram de `core/server/live/` e passaram para `.fluxstack/`, na raiz do projeto, junto dos links tipados (#116). O framework deixa de escrever na própria pasta e de importar o projeto pelo lugar em que ele próprio está: é um dos passos para o `core/` virar um pacote, atualizado com `bun update`. Nada muda no uso: criar, editar ou apagar um componente ou uma sala continua valendo ao salvar, e o build continua levando todos para o servidor pronto. O `upgrade` apaga as listas antigas que ficaram na pasta do projeto, e o primeiro `bun run dev` ou `bun run build` faz o mesmo para quem só recebeu a atualização pelo Git.
- Saíram os dois `.d.ts` que faziam as vezes das listas na conferência de tipos de um clone novo: as listas de `.fluxstack/` não entram nela, e uma lista desatualizada deixa de ser erro de tipo.
- Live Component apagado não quebra mais o build seguinte. O dev deixa em `app/server/live/auto-generated-components.ts` uma lista que ninguém lê, e ela ainda importava o arquivo apagado: o build parava com `Cannot find module './LiveX'`, num arquivo que você não escreveu. Já era assim na 1.26.0. O build agora apaga essa lista antes de conferir os tipos.
- O pacote publicado e o projeto criado a partir do repositório não levam mais as listas geradas na máquina de quem publica ou cria: a 1.26.0 saiu no npm com as três. O `.gitignore`, o `.dockerignore` e o `biome.json` do projeto conhecem a `.fluxstack/`.
- No repositório do framework, o build só regrava `core/utils/version.ts` quando a versão muda (#116). Com isso, usar o projeto (dev, build, testes e produção) não grava mais nada em `core/`: a suíte e o ensaio do projeto criado (`bun run check:project`) passam a falhar se algo gravar.
- As telas do framework (as entradas do navegador e do servidor, o roteador, `RscLink`, `Image`, `Script`, idiomas, parte pessoal) moram em `core/client/framework/`, e não mais em `app/client/src/framework/` (#116): com o pacote, uma correção nelas chega pelo `bun update` junto com a do servidor, e não só metade. Nenhum import das suas páginas muda: `../framework/RscLink` e os outros continuam lá, com uma linha cada, e `LivePage.tsx` e `LiveShell.tsx` continuam seus. O navegador baixa os mesmos arquivos; cada página leva uns 700 bytes a menos de HTML, porque a tela de "não encontrada" do framework não vai mais escrita em todas, e o CSS perde 143 bytes, de classes que só ela e o aviso de versão nova usavam.
- As opções do plugin do RSC no `vite.config.ts` vêm de `rscOptions()`, e o que o dev prepara ao ligar entra sozinho (#116). Quem editava o `entry.ssr.tsx`, para uma biblioteca de CSS-in-JS, [aponta para o seu](./LLMD/resources/libraries.md#css-in-js).
- Preparando o pacote, dois pontos que só olhavam a pasta `core/` passaram a reconhecer o framework em `node_modules`: a fronteira do build, que deixaria a configuração do servidor ir para o navegador sem aviso, e a tela de erro do dev, que deixaria de mostrar o campo com o valor errado (#116).
- Em produção, o servidor confere ao ligar se os pacotes de `dist/package.json` estão instalados. Faltando algum, diz quais e o comando que instala, e `/api/ready` responde 503 com `"pacotes": "failed"`. O guia de publicação ganhou o passo a passo [sem Docker](./LLMD/resources/deploy.md#sem-docker).
- O framework é o pacote `fluxstack` (#116). O projeto o pede com `~` (aceita a 1.27.1, e não a 1.28), declara `elysia`, `react`, `vite` e os `@fluxstack/live*`, que só podem ter uma cópia, e deixa de declarar o que só o framework usa (`winston`, `commander`, `chalk`...). `@core/...` continua valendo: o `tsconfig.json` o aponta para `node_modules/fluxstack`. O `create-fluxstack` ficou só com o modelo, o gerador e o `upgrade`. [Como funciona](./specs/00-overview.md#o-pacote-fluxstack).
- O projeto guarda a versão do modelo de que partiu em `"fluxstack": { "template": "1.27.0" }`, no `package.json`. Se o pacote instalado for de outra linha (1.28 com arquivos da 1.27), `bun run dev` e `bun run build` param antes de tudo e dizem o comando: `upgrade`, ou o `bun add` que volta à versão certa (#116).
- Os scripts do projeto chamam `flux`, o executável do pacote: `bun run dev`, `build`, `start`, `cli` e `make:live` continuam com os mesmos nomes (#116). Saíram `create` (use `bunx create-fluxstack`) e `sync-version`, que só serviam ao repositório do framework.
- O `Dockerfile` da raiz copia também a pasta `patches/`, se ela existir: sem isso, a imagem de um projeto que usa `bun patch` não instalava as dependências (#116).
- `bun run check:project`, no repositório do framework, empacota o gerador e o framework, cria um projeto como o npm o criaria e o usa do dev à produção, também num navegador; e troca o pacote por um de número maior, conferindo que só `package.json` e `bun.lock` mudam, e por um de outro modelo. O CI o roda no Linux e no Windows, com páginas no servidor e no SPA.
- O gerador aceita uma pasta que já existe e está vazia (`mkdir meu-app` e depois `bunx create-fluxstack meu-app`); antes dizia só "já existe". Pasta com qualquer arquivo continua recusada, e a mensagem diz como criar o projeto dentro dela.
- O projeto pode ser um dos `workspaces` de um monorepo, também quando o Bun instala o framework só na `node_modules` da raiz: o `tsconfig.json` criado ou atualizado ali aponta para as duas, e os tipos, o build e os ícones do dev procuram os pacotes nas pastas de cima ([guia](./LLMD/patterns/project-structure.md#in-a-monorepo)). Nesse caso a 1.26.0 já respondia 500 na página inicial do dev e deixava `dist/package.json` sem dependências.

### Desenvolvimento

- O `core/` deixou de contar com a pasta em que está, primeiro passo para o framework chegar por `bun update` (#116). A pasta do projeto é aquela em que o comando roda, e o `dev` acha os arquivos do framework ao lado de si mesmo, e não em `core/` do projeto. Nada muda no uso.
- Para religar o servidor quando você salva uma migração, o `dev` regrava `.fluxstack/restart.ts`, gerado e fora do Git, e não mais `core/dev/restart.ts` (#116). Com o framework em `node_modules`, onde o `bun --watch` não vigia nada, o servidor deixaria de religar.
- O `core/` não importa mais arquivo do projeto (#116). O `dev` e o `make:admin` carregam `app/server/index.ts`, `app/server/auth` e `app/server/db/accounts.ts` ao rodar, pelo caminho a partir da pasta do projeto, e não por `@server/...` nem por `../../app`.
- O build chama o Vite com `bun x --bun vite build`, e não mais com `bunx vite build`, que usava o Node.js quando havia um instalado (#116). O Node.js recusa TypeScript vindo de `node_modules`, onde o framework vai estar. O `dev` e a geração de páginas já rodavam no Bun.
- O log do framework continua dizendo qual arquivo dele escreveu a linha quando o framework está em `node_modules` (#116). Quem acha o arquivo pulava tudo o que vem de lá: a linha ia para a conta de quem chamou o framework, e o terminal do `dev` a mostrava com `[unknown]` no fim.
- Com o framework em `node_modules`, um erro no navegador derrubava o servidor do `dev`: para achar o componente, a tela de erro tentava ler como arquivo um módulo que só existe dentro do Vite (#116).
- O `dev` acusa o nome que não existe também quando o arquivo importado repassa os de outro com `export *`: antes o nome virava `undefined` na página, sem erro. E uma página com `export default` e `export *` não é mais recusada por falta do `default`.
- Erro de configuração ao ligar em português, dizendo a variável e o que se espera dela: `PORT precisa ser um número (campo 'server.port'); valor recebido: "abc"`, no lugar de `Field 'port' (from PORT): expected a number (got: "abc")` (#174). O texto vem do `@fluxstack/config` seguinte ao 1.1.0, que também põe um código em cada erro. A tela de erro e o terminal do dev reconhecem o erro por esse código, e não mais pelo texto, e continuam dizendo o que escrever no `.env`. Com o 1.1.0, que projetos já criados podem ter, o erro é reconhecido pelo texto em inglês, como antes. A variável que falta em dois campos aparece uma vez só na lista do `.env`.
- `bun run check:speed` (neste repositório): cria um projeto com este código e outro com a última versão do npm e mede os dois lado a lado, build e páginas, para uma versão não ficar mais lenta sem ninguém ver (#175).
- Com uma página aberta, o `bun run dev` às vezes não voltava depois de uma mudança no servidor: o site parava de responder, sem nada no terminal, até você salvar outro arquivo. Já era assim na 1.26.0. Para saber se a porta está livre, o Vite liga nela um servidor de teste e espera ele fechar; o navegador, que tenta voltar sem parar, conectava nele e o prendia. Agora o FluxStack abre a porta do Vite direto.
- Projeto aberto por uma junção do Windows: o `bun run dev` vê arquivo criado e alterado no servidor. Antes (também na 1.26.0) ligava e nunca religava, sem aviso.
- Erro de import ao ligar o servidor mostra a linha certa. Nome que o arquivo não exporta aponta o `import` que o pede, e não a primeira linha do arquivo importado; e `@config/system/loja.config`, que não existe, aparece inteiro, e não como `@config/system`. Nome reexportado que não existe (`export { x } from '@config'`) também ganha a linha: antes o erro não dizia nem o arquivo. Já era assim na 1.26.0.

### Configuração

- `swaggerPlugin.with({ intro, tags, securitySchemes })`: os textos da documentação são do projeto (`config/system/swagger.config.ts`) e entram no plugin por opção, em `app/server/index.ts` (#116).
- O projeto novo guarda a escolha dos links conferidos em `"fluxstack": { "typedLinks": true }` no `package.json`; antes o gerador trocava um padrão em `config/system/build.config.ts` (#116). O `upgrade` de um projeto 1.26 escreve a linha, menos para quem os tinha desligados, que continua assim; e `TYPED_LINKS` no `.env` continua tendo preferência.
- O `bun run build` lê a configuração do projeto (`config/index.ts`) antes de montar qualquer coisa, também com `--frontend-only` e `--backend-only`: um valor errado para o build na hora, com a variável, o arquivo e a linha, como no `dev` (#116). Uma configuração que não está em `config/index.ts` ainda pode falhar ao gerar as páginas, e a mensagem manda corrigir o `.env`, e não mais desligar a geração com `prerender = false`.
- O erro de configuração esconde também o segredo com nome em português (`PAGAMENTO_SENHA`, `CHAVE_PIX`), com o `@fluxstack/config` seguinte ao 1.1.0 (#174); com o 1.1.0, só os nomes em inglês. Para outro nome, `sensitive: true` no campo ([guia](./LLMD/config/declarative-system.md#secrets-in-error-messages)).
- Os campos da configuração do framework (porta, sessão, cache, plugins...) moram no pacote (`@core/config/system/`), e nenhum arquivo do framework importa mais a pasta `config/` do projeto (#116). Para o código que lê a configuração nada muda: `@config`, `@config/system/<parte>.config` e `config/index.ts` continuam valendo, os valores continuam vindo do `.env`, e um valor errado continua impedindo o servidor de ligar, com a variável e o campo no terminal. As configurações do seu projeto seguem em `config/<nome>.config.ts`, e um valor errado numa delas, no `dev`, agora aparece também no navegador: antes só o terminal dizia.

### Segurança no navegador

- Nenhum código chega mais ao navegador como texto (#173). Saíram a rota `/api/__plugins/client-hooks`, o `new Function` que rodava o que ela entregava, o `<meta name="plugin-hooks-hash">` das páginas e os códigos de plugin em `/swagger/start.js`. O código de navegador de um plugin é um módulo que o projeto importa e que entra pelo build.
- O build recusa código do servidor também pelos caminhos que escapavam, todos já na 1.26.0: o que um web worker importa, `new URL('<arquivo do servidor>', import.meta.url)`, o `url(...)` de um CSS, o que o `index.html` aponta, o `.env`, o texto de um arquivo `'use server'` pedido com `?raw` e, no Windows, o import com maiúsculas trocadas (`../../SERVER/precos`). O erro é o mesmo dos outros casos, com o arquivo que importa. Um worker que importa um Live Component recebe o stub, como uma tela. No CSS e no `index.html`, imagem, fonte e mídia que moram em `app/server/` continuam passando.

### `upgrade`

- No fim (e no `--dry-run`), o `upgrade` lista o que saiu nesta versão e o projeto ainda usa, com o arquivo e a linha: os scripts do `package.json` que chamam `make:component`, já com o comando trocado, e as chamadas de `clientHooks.register` em `plugins/`, `app/` e `config/` (#173). Com algum na lista, ele não diz "Pronto": nos dois casos tipos, testes e build passam.
- As marcas das notas ganharam `script=texto`: a linha só aparece para quem tem, no `package.json` já atualizado, um script com o texto (#173). `lista=texto` vale para quem tem o texto na lista do fim: a nota e a lista aparecem juntas. E `usa=texto` não conta mais a linha que é só comentário.
- O `upgrade` leva o projeto para o pacote `fluxstack` (#116): a pasta `core/` sai, `package.json`, `tsconfig.json`, `vite.config.ts` e `config/` passam a apontar para o pacote, e nenhum arquivo de `app/` que você escreveu é mexido. Dali em diante uma correção chega com `bun update fluxstack`, e o `upgrade` só é preciso quando o modelo (`app/`, `config/`) mudar, numa 1.28; rodado sem necessidade, ele diz isso e não faz nada. O que estava em `core/` fora do Git (as listas geradas, um rascunho seu) sai junto.
- Desistir traz o projeto de volta como era, com a pasta `core/`: os comandos impressos devolvem também o que o Git não guardava ali. Antes, um projeto 1.23 ficava com erro de tipos até o próximo build.
- A rota, o plugin ou o grupo do Swagger que você pôs colado numa linha que a versão nova trocou ou tirou não é mais conflito: ficam as suas linhas e a mudança. Quando há mesmo o que escolher, a tela diz qual linha apagar em `app/server/routes/index.ts` e em `config/system/swagger.config.ts`.
- Se, ao resolver um conflito, um `.use(...)` seu sair de `app/server/index.ts` ou de `app/server/routes/index.ts`, o `upgrade` avisa no fim: sem ele o site perde o plugin ou a rota, e tipos, testes e build passam.
- O `--dry-run` lista também a parte da configuração do framework que o seu `config/index.ts` troca por outra.

### Live Components

- Em produção, a demonstração `/auth` mostra o login do site no lugar dos tokens `admin-token`, `user-token` e `mod-token`, que o servidor só aceita em desenvolvimento (#176). Antes o campo e os botões continuavam na tela, e "Entrar" não fazia nada. Com as páginas no servidor é o link para `/entrar`, que a página passa na prop nova `siteLogin` de `AuthDemo`; no SPA, a rota `POST /api/auth/login`. Quem escolhe é o build (`import.meta.env.DEV`), e não o pedido: o HTML continua igual para todos.
- Em desenvolvimento, um token recusado em `/auth` mostra o motivo; antes a tela ficava como estava (#176). O aviso some ao mudar o token e ao entrar, também pelo site em outra aba.
- Quem entra no site com uma conta de papel `admin` consegue apagar no painel de `/auth`: o papel traz as permissões que os exemplos pedem, `users.delete` e `chat.admin` (#176). Antes nenhuma conta do site tinha permissão alguma, e o servidor recusava sempre. A lista é a `ROLE_PERMISSIONS` de `app/server/auth/live.ts`; uma conta com `getPermissions()` continua dizendo as suas. O painel trancado passa a dizer que o papel vem de `bun run cli make:admin`, em projeto com banco.

### Testes

- O teste de `/auth` no navegador entra com `admin-token` e confere que o painel protegido montou e que a ação com permissão roda; o anterior só achava um rótulo da própria tela (#176). A tela de produção é conferida num Chrome, com páginas no servidor e no SPA, em `tests/integration/live/auth-demo-production.test.ts`; o CI instala o Chromium do Playwright, e sem ele esse teste falha em vez de ser pulado.

### Desempenho

- Com o Bun 1.4, o build leva cerca de metade do tempo da 1.26.0 (#175); com o 1.5, em que a compressão máxima já era rápida, o ganho é pequeno, de 0 a 8%. Num projeto novo, no Linux com o Bun 1.4: de 6,8 s para 3,8 s com páginas no servidor, e de 5,5 s para 2,4 s no modo SPA. A tela do `/swagger` era compactada no máximo a cada build, o que com o Bun 1.4 levava segundos, sem aparecer no tempo das fases. Agora usa um nível mais baixo, umas 15 vezes mais rápido; o arquivo dela, que só quem abre a tela baixa, passa de 368 KB para 402 KB. Os arquivos do site continuam na compressão máxima. O build também diz quanto levou em "Arquivos do Docker".
- Página montada para quem entrou: a que já está pronta e não tem parte pessoal, que é o caso comum, sai sem passar pelo stream que junta as partes no fim (#175). É pouco, menos de 0,1 ms por página.

## [1.26.0]

Do `create` ao site no ar, com login, banco e tempo real já prontos: contas completas, SQLite ou Postgres com migrações, página guardada que sai na hora também para quem está logado, e publicação com Docker sem derrubar quem está no site. Quem só atualiza já ganha um site mais leve: no projeto que medimos, a primeira visita caiu de 506 para 121 KB.

### Mudanças que pedem atenção ao atualizar

- Em cada Live Component que a tela grava (`$field`, `$set`, `initialState` do `Live.use`), escreva `static updatableFields = ['nome', 'email'] as const` com esses campos: sem a lista, o navegador não grava mais campo nenhum (#169). Para os que só vão no `initialState`, `static mountFields = ['username'] as const`; para ficar como antes, `static updatableFields = '*'`; onde só as actions mudam o estado, `static updatableFields = []`. Para achar todos de uma vez, rode `bun run dev`: ao ligar, ele lista os componentes com estado e sem nenhuma das duas listas, com o arquivo e a linha da classe. Uma gravação recusada aparece no terminal e na tela do dev com o campo e a linha a escrever; em produção, o navegador recebe `PROPERTY_REJECTED`, o campo não muda e o servidor registra a primeira recusa de cada campo. O `upgrade` lista, no fim, cada classe sem a lista, com os campos que as telas gravam. Os componentes do modelo e os criados por `make:live` já declaravam a lista. <!-- upgrade: nunca -->
- Apague do `.env` as variáveis que o servidor lista ao ligar: eram aceitas e não mudavam nada (#94, #155). São `MAIL_*`, `STORAGE_*`, `REDIS_ENABLED`, `REDIS_URL`, `JWT_EXPIRES_IN`, `JWT_AUDIENCE`, `JWT_ISSUER`, `API_PREFIX`, `APP_DESCRIPTION`, `DATABASE_PROVIDER`, `DATABASE_SSL`, `DATABASE_CONNECTION_TIMEOUT`, `BUILD_MINIFY`, `BUILD_SPLIT_CHUNKS`, `BUILD_TREESHAKE`, `BUILD_REMOVE_UNUSED_CSS`, `BUILD_OPTIMIZE_IMAGES`, `LOG_TRANSPORTS`, `LOG_STACK_TRACE`, `LOGGER_PLUGIN_ENABLED` e `FLUXSTACK_PLUGINS_*`. O `servicesConfig` e o `systemConfig` saíram junto: se o seu código lia um campo deles, o `bunx tsc` acusa; declare o seu em `config/`: <!-- upgrade: precisa; env=MAIL_*,STORAGE_*,REDIS_ENABLED,REDIS_URL,JWT_EXPIRES_IN,JWT_AUDIENCE,JWT_ISSUER,API_PREFIX,APP_DESCRIPTION,DATABASE_PROVIDER,DATABASE_SSL,DATABASE_CONNECTION_TIMEOUT,BUILD_MINIFY,BUILD_SPLIT_CHUNKS,BUILD_TREESHAKE,BUILD_REMOVE_UNUSED_CSS,BUILD_OPTIMIZE_IMAGES,LOG_TRANSPORTS,LOG_STACK_TRACE,LOGGER_PLUGIN_ENABLED,FLUXSTACK_PLUGINS_*; usa=servicesConfig,systemConfig -->

  ```ts
  // config/mail.config.ts
  import { config, defineConfig } from '@core/config/define'
  export const mailConfig = defineConfig({ host: config.string('MAIL_HOST', '') })
  ```
- Apague também `JWT_SECRET` e `APP_SESSION_SECRET`: produção não os exige mais, e quem os define liga com um aviso (#155). Nada era assinado com eles, e a senha e a sessão nunca dependeram dos dois. O segredo que faz diferença é o `LIVE_STATE_SECRET`, que mantém as telas Live abertas entre um deploy e outro. <!-- upgrade: precisa; env=JWT_SECRET,APP_SESSION_SECRET -->
- (páginas no servidor) O cabeçalho saiu de `framework/` e passou a ser do projeto: `framework/RscNav.tsx` e `UserMenu.tsx` agora são `components/SiteHeader.tsx` e `components/UserMenu.tsx`, e quem os põe na tela é `pages/_layout.tsx` (#128). `framework/RscHomePage.tsx`, a página inicial de exemplo, é `components/Welcome.tsx`. O `upgrade` leva junto o que você mudou neles quando reconhece o arquivo novo; quando não (o `RscNav.tsx` de antes da 1.25), vira conflito, e ele mostra o comando que lista a sua mudança, para refazê-la no arquivo novo. <!-- upgrade: precisa; mudou=framework/RscNav.tsx,framework/UserMenu.tsx,framework/RscHomePage.tsx -->
- (páginas no servidor) Se você já tem `pages/_layout.tsx` na raiz, ponha nele o cabeçalho, o `<main>` e o link de pular o menu, ou o site fica sem eles (#128). O `upgrade` mostra o arquivo novo como conflito; o trecho está em "Páginas e formulários", abaixo. Atributos seus em `<html>` e `<body>` saem de `framework/RscRoot.tsx` e vão para `export const document`, nesse mesmo arquivo. <!-- upgrade: precisa; tem=app/client/src/pages/_layout.tsx -->
- Junte ao seu projeto a rota `/api/ready` (`app/server/routes/index.ts`) e o `app/server/ready.ts` novo: o `HEALTHCHECK` gerado pelo build passou a usá-la, e sem ela o contêiner fica `unhealthy` (#146). <!-- upgrade: precisa; mudou=app/server/routes/index.ts -->
- Se algo no endereço do seu site ainda é servido só por HTTP, defina `SECURITY_HSTS_MAX_AGE=0` antes de atualizar: em produção com HTTPS o site passa a mandar HSTS, e por 180 dias o navegador recusa esse endereço sem HTTPS (#113). <!-- upgrade: precisa -->
- Se uma Server Action usa `t.Files()` com `parseInput`, trate o campo como lista também com um arquivo só, como o tipo sempre disse. E se ela converte à mão um `t.Date()`, um `t.BooleanString()` ou um `t.ObjectString()`, tire a conversão: o valor já chega convertido. <!-- upgrade: precisa; usa=t.Files(,t.Date(,t.BooleanString(,t.ObjectString( -->
- Troque `make:component` por `make:live` nos seus scripts: o nome antigo funciona nesta versão, com um aviso, e sai na próxima (#154). <!-- upgrade: acusa -->
- Precisa do `@fluxstack/live` 0.13.0. No navegador, o `delta` que `onStateChange(state, delta)` recebe pode trazer `{ $list: ... }` no lugar de uma lista; o `state` não muda. `$list` deixa de poder ser nome de campo do estado. <!-- upgrade: saber; usa=onStateChange,$list -->
- (páginas no servidor) Quem grava pela API e mostra o dado numa página com `export const cache = { tags }` ou `{ revalidate }` precisa chamar `revalidateTag`: essas páginas agora servem a cópia guardada também a quem está logado, manda `Authorization` ou abre com query (`?utm_source=...`) (#138). O conteúdo é o mesmo de antes; muda a idade. Página sem `cache` declarado fica como estava. Quem mudou `framework/entry.rsc.tsx` deve manter a linha `isShared` que o `upgrade` traz: sem ela, nada disso vale. <!-- upgrade: saber; usa=export const cache -->
- (páginas no servidor) Para o prazo exato de uma página, defina `RSC_CACHE_SWR=0`: o padrão (60 s) agora vale também no servidor, e a página com prazo é mostrada por até `prazo + RSC_CACHE_SWR` segundos (#139). Um driver próprio (`setRscCacheDriver`) passa a receber as páginas com esse prazo somado. Em página que usa dado com prazo (`cached(..., { revalidate })`, `liveState`), o `stale-while-revalidate` enviado ao CDN não passa mais do prazo do dado: o CDN volta ao servidor mais cedo. <!-- upgrade: saber -->
- (páginas no servidor) Se o seu site conta com um CSS importado numa página qualquer para valer em todas, importe-o em `pages/_layout.tsx` ou em `src/index.css`: o CSS de uma página ou de um `_layout.tsx` agora só vai para ela, ou para as páginas daquela pasta (#165). <!-- upgrade: saber; usa=.css',.css" -->
- Quem comparava o texto da resposta de uma rota que não existe ou de um JSON malformado (`NOT_FOUND`, `Bad Request`) deve olhar o status ou o campo `error`: as duas respondem em JSON (`{ success: false, error: 'NOT_FOUND', message }`), e não mais em texto puro (#156). <!-- upgrade: saber; usa=NOT_FOUND,Bad Request -->
- Se o seu servidor recebe só a pasta `dist/`, sem o `core/`, ligue com `bun dist/index.js`: o `bun run start` agora passa pelo `core/cli` (#154). <!-- upgrade: saber -->
- Projetos com `--db sqlite`: se você acrescentou tabelas ao `SCHEMA` de `app/server/db/index.ts`, fique com a versão nova do arquivo no conflito do `upgrade` e leve as suas tabelas para um `app/server/db/migrations/0002_...sql`, mantendo o `IF NOT EXISTS` (#121). As tabelas saíram do `SCHEMA` e passaram para arquivos nessa pasta. Os dados não mudam: o `0001` usa `IF NOT EXISTS` e, num banco que já existe, só fica registrado. O `upgrade` também põe `db()` em `app/server/index.ts`: o banco abre ao ligar, e uma migração com erro impede o servidor de subir. Passo a passo em [Banco de dados](./LLMD/resources/database.md#vindo-da-125). <!-- upgrade: precisa; banco=sqlite; mudou=app/server/db/index.ts -->
- Se o seu código importava um arquivo de `core/` que nada usava, o `bunx tsc` acusa: troque pelo que a lista do CHANGELOG indica (#155). Saíram cerca de 2.700 linhas de cada projeto: <!-- upgrade: precisa; usa=core/server/middleware,core/server/rooms,core/server/services,core/client/state,hooks/useAuth,core/client/fluxstack,core/config/schema,core/server/framework,builtInPlugins,buildExecutable,from 'uuid' -->
  - `core/server/middleware` (`createMiddleware`, `createGuard`, `createRateLimit`...): `new Elysia({ name }).derive({ as: 'scoped' }, ...)` ou `.onBeforeHandle({ as: 'scoped' }, ...)`. O limite do login está em `app/server/auth/RateLimiter.ts`;
  - `core/server/rooms`: as salas são do `@fluxstack/live`;
  - `core/server/services` (`BaseService`, `ServiceContainer`): uma classe ou um módulo comum, como em `app/server/controllers/`;
  - `core/client/state`, `core/client/hooks/useAuth.ts` e `core/client/fluxstack.ts`: `useSessionUser` diz quem entrou, e `zustand` continua instalado;
  - `core/config/schema.ts` e `core/server/framework.ts`: importe de `@config` e de `@core/server`;
  - `builtInPlugins` e as outras listas de `core/plugins/built-in`, `core/server/plugins/database.ts` e `buildExecutable`: nada os chamava;
  - a dependência `uuid`: `crypto.randomUUID()` faz o mesmo. Se o seu código a importa, `bun add uuid`.
- Se o seu código chamava `FluxStackError.toResponse()`, use os campos do erro (`code`, `statusCode`, `userMessage`): o método e o tipo `ErrorSerializedResponse` saíram. Era ele que fazia o erro sair com 200. <!-- upgrade: precisa; usa=toResponse(,ErrorSerializedResponse -->
- Quem mudou `main.tsx` (SPA) ou `framework/entry.browser.tsx` deve acrescentar a chamada `reloadWhenOutdated()` que o modelo ganhou (#145). <!-- upgrade: precisa; mudou=src/main.tsx,framework/entry.browser.tsx -->
- (páginas no servidor) Confira os títulos das páginas: `title`, `description` ou `metadata` que já existia num `_layout.tsx`, e era ignorada, passa a valer para as páginas da pasta (#142), e página sem título mostra `APP_NAME` na aba, e não mais "FluxStack" (#128). <!-- upgrade: saber -->
- (páginas no servidor) Se um CDN na frente do site tem regra própria para `Cache-Control`, confira duas respostas que mudaram: a primeira visita de um anônimo a uma página pública já guardada sai `private, no-cache`, e não mais `private, no-store` (é a resposta que leva o cookie CSRF) (#115), e página com `Cache-Control: public` que saia com `Set-Cookie` (posto por um `onRequest` seu, por exemplo) passa a sair `private, no-store`. Com sessão, `Authorization`, `cache = false`, Server Action e página ainda em envio, continua `no-store`. <!-- upgrade: saber -->
- Defina `SWAGGER_VERSION` se quiser outro número em `/swagger`: ele mostra a versão do seu app (`APP_VERSION`, padrão `1.0.0`), e não mais a do FluxStack (#155). <!-- upgrade: saber; env=SWAGGER_ENABLED=true -->
- (páginas no servidor) Se você monta com `RSC_PRERENDER=false`, passe a parte que usa uma biblioteca de tela para um arquivo `'use client'`: a página que a importa no servidor agora para o build, com o nome do arquivo. Antes passava, e em produção respondia 500. <!-- upgrade: precisa; env=RSC_PRERENDER=false -->
- (SPA) Antes de ligar as páginas no servidor (`RSC_ENABLED=true`), crie um arquivo em `pages/` para cada rota de `App.tsx`: elas deixam de valer, e a página inicial passa a ser `pages/index.tsx` (#152). O `dev` e o `build` listam as rotas que ainda não têm página; o passo a passo está em [Páginas](./LLMD/reference/routing.md#de-spa-para-páginas-no-servidor). <!-- upgrade: saber -->
- Plugin que manda código para o navegador como texto (`context.clientHooks.register`) continua funcionando nesta versão, com um aviso ao ligar que diz qual é, e deixa de funcionar na próxima: publique o código como módulo ([guia](./LLMD/resources/plugins-external.md#browser-code)). O plugin de CSRF não depende mais disso, em nenhuma versão dele (#171). <!-- upgrade: acusa -->
- (SPA) Se o `upgrade` apontar conflito em `app/client/src/main.tsx`, fique com a linha `import '@core/client/csrf-fetch'` no topo (#171). <!-- upgrade: precisa; mudou=src/main.tsx -->
- Projetos com `--db sqlite`: a migração `0002_email_confirmado.sql` acrescenta a coluna `email_verified_at` a `users`. As contas que já existem começam com o e-mail não confirmado, e nada passa a exigir a confirmação (#123). <!-- upgrade: saber; banco=sqlite -->
- Um provider de contas seu (`initAuth({ provider })`) continua funcionando. Para "esqueci a senha", ele precisa do método novo `updateAccount`: [Contas com outro banco](./LLMD/resources/account-emails.md#com-outro-banco) (#123). <!-- upgrade: saber; frases=2; usa=implements UserProvider -->
- Em produção, o servidor avisa ao ligar se não consegue enviar e-mail. Se o seu site não usa "esqueci a senha", o aviso não muda nada (#123). <!-- upgrade: acusa -->
- No Windows e no macOS, `/api/static/Logo.png` não abre mais `logo.png`: responde 404, como já era no Linux. Confira os endereços escritos à mão. <!-- upgrade: saber; usa=/api/static/ -->
- `cached()` e `cachedComponent()` criados dentro do render de uma página com `cache = false` (ou de uma parte pessoal) deixam de guardar: a função roda a cada chamada, com um aviso no console. O que ela captura de fora não entra na chave, e o dado de uma pessoa ia para as outras. Defina-os no topo do módulo e passe o id da pessoa como argumento (#138). <!-- upgrade: saber; usa=cached(,cachedComponent( -->
- Quem comparava o `message` de uma resposta da API deve comparar o status ou o campo `error`: os textos em inglês passaram para português (#81). "You must be logged in to access this resource." agora é "Entre na sua conta para acessar isto.", "Route not found" é "Esta rota não existe", e assim com login, cadastro, senha, limite de tentativas, os `FluxStackError` e o `summary` do 422. Os códigos (`Unauthenticated`, `NOT_FOUND`, `TooManyAttempts`...) não mudaram. <!-- upgrade: saber; usa=message).to,.message ==,message.includes -->
- Se um script seu espera um texto do log ou de um comando, troque pelo texto novo ou, melhor, por `/api/ready` e pelo código de saída: o servidor, o build e a linha de comando passaram a escrever em português (#81). `Server ready!` agora é `Servidor no ar!`, e `Build Completed Successfully` é `Build concluído`. <!-- upgrade: saber; usa=Server ready,Build Completed -->

### Contas

- "Esqueci a senha", confirmação de e-mail e troca de e-mail, com as telas prontas (`/entrar/esqueci`, `/entrar/nova-senha`, `/entrar/confirmar-email` e `/conta`) e com as rotas da API para SPA e celular (#123). Você só escreve a função que envia, em `app/server/auth/mail.ts` (Resend, SMTP ou outro), e define `APP_URL`; em desenvolvimento o link aparece no terminal. O link vale uma vez e tem prazo, a resposta não diz se a conta existe, e trocar a senha encerra as sessões em todos os aparelhos. Funciona com as contas na memória e com `--db sqlite`. Guia: `LLMD/resources/account-emails.md`.
- Quando o e-mail da conta muda, as outras sessões da pessoa caem e o endereço antigo é avisado. Se ele estava confirmado, o aviso traz um link que desfaz a troca por 7 dias; se não, vai sem link, porque o endereço pode ser de um desconhecido (#123).
- Mudou `AUTH_BCRYPT_ROUNDS` ou `AUTH_HASH_ALGORITHM`? O login certo regrava o hash da conta também no SQLite e no Postgres; só acontecia com as contas na memória. Subindo o custo, o tempo da senha errada não diz mais quem tem conta antiga (#123).
- Limites de login que não prendem quem está certo (#123): muitos erros do mesmo IP não trancam mais quem já entrou na conta naquele navegador; `AUTH_FAILED_LOGINS_PER_ACCOUNT` (100 por dia) freia quem tenta uma conta a partir de muitos endereços, e a dona continua entrando pelo navegador que já usou ou pelo link do e-mail. IPv6 conta pelo `/64`. Em produção, o servidor avisa se há um proxy na frente e `TRUST_PROXY` está desligado.
- Um estranho que pede "esqueci a senha" sem parar não impede mais a dona de pedir: passada a cota do endereço, a resposta é a de sempre e nada é enviado. Confirmar o próprio e-mail e trocar para outro têm cotas separadas (#123).
- `AUTH_REGISTRATION=closed` fecha o cadastro, e `bun run cli make:admin <email>` cria o primeiro administrador ou dá o papel a uma conta que existe. Se o e-mail dela não foi confirmado, pede uma senha nova: um estranho pode tê-la criado (#123).
- A conta diz se o e-mail foi confirmado: `user.isEmailVerified()`, e `emailVerified` em `/api/auth/me` e no `$auth.session` dos Live Components (#123).
- Guia de [login com Google e GitHub](./LLMD/resources/social-login.md) (#124), com a biblioteca `openid-client`: a pessoa entra pela mesma sessão e pelas mesmas contas do login com senha.
- Trocar a senha estando logado, em `/conta` e em `POST /api/auth/password/change` (#123): pede a senha atual, com limite de tentativas, derruba as outras sessões da pessoa e mantém a dela. As telas Live abertas acompanham. Com `mailer`, toda troca de senha, também a do link, manda o aviso "Sua senha foi trocada".

### Banco de dados

- `create-fluxstack --db postgres` (#122): contas, sessões e tarefas no Postgres de `DATABASE_URL`, com o cliente SQL do Bun e sem dependência nova. `import { sql } from '@server/db'` e `` await sql`SELECT ...` `` nas suas consultas; as migrações são as mesmas da #121, aplicadas ao ligar, com uma trava que deixa vários servidores ligarem juntos. O projeto traz `docker-compose.dev.yml` e `bun run db:up` para desenvolver. Vários servidores no mesmo banco dividem login, sessões e a fila: cada tarefa roda uma vez, e `single` e `every` valem entre todos. Com o banco fora do ar, o servidor não liga e diz onde tentou; se ele cai no meio, `/api/ready` responde 503 e tudo retoma sozinho quando volta. `DATABASE_POOL_MAX` (10) limita as conexões por processo. O SQLite continua no `bun:sqlite`; as duas variantes passam pelo mesmo teste de contrato, que no CI roda sempre com Postgres. `bun test` usa um banco à parte (`app_test`), criado vazio a cada execução, e é nele que o `runAction` cria as contas: os testes nunca tocam no banco do desenvolvimento. Guias: [Postgres pronto](./LLMD/resources/database.md#postgres-pronto), [cópia de segurança](./LLMD/resources/database.md#cópia-de-segurança-no-postgres) e [publicar com Postgres](./LLMD/resources/deploy.md#com-postgres).
- No `bun run dev`, salvar uma migração nova ou corrigida religa o servidor, que a aplica na hora; antes era preciso reiniciá-lo à mão, também para sair da tela de erro. Editar uma que o banco já aplicou mostra um aviso no terminal: ela não roda de novo.
- Com `--db postgres`, o `docker-compose.yml` que o build gera já traz o Postgres, com volume, sem porta publicada, e o site espera por ele: você só define `POSTGRES_PASSWORD` no `.env`. Com um banco gerenciado, `MANAGED_DATABASE_URL` e `POSTGRES_REPLICAS=0`, e o do compose não sobe. O arquivo também perdeu o `version`, que o Docker avisava ser obsoleto.
- Migrações (#121): cada mudança no banco é um arquivo `.sql` numerado em `app/server/db/migrations/`, aplicado em ordem ao ligar o servidor e anotado na tabela `migrations`. Um arquivo é uma transação: com erro, nada fica pela metade, o servidor não liga e a mensagem diz qual arquivo foi. Vários servidores ligando juntos aplicam uma vez só, e quem chega durante uma migração demorada espera por ela (até 10 minutos) em vez de desistir aos 5 s. Durante a migração as chaves estrangeiras ficam desligadas e são conferidas antes de gravar: recriar uma tabela não apaga mais as linhas das que apontam para ela. O build leva a pasta para `dist/`.
- Guia de [cópia de segurança](./LLMD/resources/database.md#cópia-de-segurança) do SQLite (#135): `VACUUM INTO` em vez de copiar o arquivo, que perde as gravações recentes ou segura o servidor, e como escrever scripts que usam o mesmo banco sem parar os pedidos por até 5 s. O prazo de espera não virou opção: baixá-lo troca uma espera rara por falhas em situações normais.
- Guia de [Drizzle](./LLMD/resources/database.md#drizzle-opcional) (#92): consultas tipadas sobre a conexão que o projeto já tem, sem abrir outra, e com o `.sql` do `drizzle-kit generate` aplicado pelas migrações do projeto. O framework continua sem ORM.

### Cache

- Quem está logado recebe a cópia das páginas com `cache` declarado, em vez de um render a cada visita (#138). É seguro porque o render dessas páginas nunca enxergou quem pediu; agora, além disso, o que vai para o cache é montado sem cookie, sem `Authorization` e sem a query de quem pediu. `/blog` e `/blog/:slug` do modelo declaram `cache`.
- Página com prazo vencido responde na hora (#139). Antes, a cada vez que o prazo vencia, um visitante esperava o render inteiro. Agora, por `RSC_CACHE_SWR` segundos depois do prazo, quem entra recebe a cópia e a página é remontada por trás, uma vez só, mesmo com vários pedidos juntos; a visita seguinte já traz a nova. Se a remontagem falhar, a cópia continua e o erro vai para o log. A cópia vencida sai com `s-maxage=1, stale-while-revalidate=0`, para um CDN não somar o prazo dele. `revalidateTag` e `revalidatePath` continuam descartando na hora.
- `onRevalidate(tags, fn)`, de `@server/cache`: o servidor ouve `revalidateTag` (#130). Um Live Component chama no `onMount` e busca o dado de novo, e quem está com a tela aberta vê a mudança feita por uma rota, uma Server Action ou outra pessoa. Invalidações seguidas viram uma chamada; a mesma função nunca roda duas vezes ao mesmo tempo; vale no processo que invalidou. Guia: `LLMD/resources/page-cache.md`.
- A página de chegada volta na hora no "voltar" do navegador (#115). A primeira visita de cada pessoa saía `no-store` por levar o cookie CSRF, e o Chrome a recarregava inteira; agora sai `private, no-cache` e volta do cache de voltar e avançar, com ou sem Live Component. Um Chrome de verdade confere no teste (`tests/integration/rsc/back-button.test.ts`) que, depois de sair da conta, voltar não mostra o nome de quem saiu.
- `HybridCacheDriver` aceita `maxEntries` (#134): ao passar do teto, sai do disco a entrada gravada há mais tempo. Sem a opção nada muda: o que vence continua sendo apagado a cada minuto, mas entradas sem prazo se acumulam.
- Teste de vazamento com carga no repositório (`tests/integration/rsc/page-leak.test.ts`): 24 pessoas ao mesmo tempo num servidor de produção, cada uma com um segredo no cookie, na sessão, no `Authorization` ou na query. Uma página que vaza de propósito prova que o teste acusa.
- `personal()`: uma parte de cada pessoa dentro de uma página guardada (#138). A página igual para todos sai do cache na hora, com um `fallback` no lugar da parte, e o servidor monta só a parte, enxergando quem pediu (`currentUser()`, `pageRequest()`), e a manda no fim da mesma resposta. É o que o Next chama de Partial Prerendering.

  ```tsx
  import { personal } from '../framework/personal'
  const Cart = personal('cart', async ({ currency }: { currency: string }) => {
    const user = await currentUser()
    return <a href="/carrinho">{await countItems(user, currency)} itens</a>
  })
  export const cache = { tags: ['produtos'] }
  export default () => <><Produto /><Cart currency="BRL" fallback={<a href="/carrinho">Carrinho</a>} /></>
  ```

  Na navegação por link a página vem do cache e as partes chegam num segundo pedido, de endereço próprio (`/produto.parts.rsc`), sempre `private, no-store`. A parte se atualiza depois de uma Server Action, de uma gravação pelo `api` do Eden e quando alguém entra ou sai, em qualquer aba. Se ela falha, fica o `fallback` e o resto da página segue; `redirect()` leva à outra página. Numa página com `cache = false` ela é montada no lugar. Medido no Chromium, num projeto criado e em produção, com uma página cujo conteúdo leva 300 ms para montar e um dado da pessoa de 50 ms: contra a mesma página com `cache = false`, o primeiro conteúdo de quem está logado caiu de 572 para 184 ms e o carrinho dele de 484 para 238 ms. Com conteúdo que não custa nada para montar, o primeiro conteúdo cai de 276 para 176 ms e o dado da pessoa aparece no mesmo tempo (214 e 222 ms): a parte depende do JavaScript da página. Guia em [Cache](./LLMD/resources/page-cache.md#parte-pessoal-personal).
- O que uma parte pessoal devolve nunca entra na cópia guardada nem chega a outra pessoa, e isso não depende de quem escreve a página: as props vêm da cópia do servidor (o navegador não escolhe a parte nem as props), a resposta que leva uma parte não sai `public` nem vira 304, e `personal()` dentro de `cachedComponent()` lança. `tests/integration/rsc/personal-leak.test.ts` prova com carga: 24 pedidos juntos por rodada, cada um com um segredo, partes que demoram, falham, fazem `redirect()` e `notFound()` e invalidam a própria página enquanto ela vence e é remontada, um CDN na frente que guarda tudo que sai `public`, robôs, e uma página de controle que vaza de propósito e é acusada.
- O HTML de uma página com parte pessoal sai `private, no-store`, também para o anônimo: não fica no CDN nem vira 304. O servidor continua sem montar a página, e a navegação por link continua usando a cópia `public`. Uma parte no `_layout` da raiz faz isso com todas as páginas.
- O que é guardado para todos (`cached()`, `cachedComponent()` e a página em cache) é calculado fora de todo contexto de quem disparou o cálculo, e não só do pedido da página. Antes, uma leitura memorizada com o `cache()` do React no render de uma pessoa (numa página com `cache = false` ou numa parte pessoal) era devolvida, já pronta, a um `cached()` chamado em seguida, e o resultado ficava guardado para os outros. O mesmo valia para um `AsyncLocalStorage` que o app pusesse em volta do pedido. O id do pedido nos logs e o `after()` continuam valendo lá dentro.
- As partes pessoais levam a marca do login de quem as pediu. Se alguém entra ou sai em outra aba entre o HTML e o JavaScript da página, a parte que veio no HTML não é mostrada: fica o `fallback` e as partes são pedidas de novo para quem está no navegador.
- Uma regra do `proxy` que põe `CDN-Cache-Control`, `Surrogate-Control` ou `Cloudflare-CDN-Cache-Control` em toda resposta não vale mais para a resposta de uma pessoa (`private` ou `no-store`), como já era com o `Cache-Control`. Esses headers valem mais que o `Cache-Control` para o CDN que os lê.

### Páginas e formulários

- **Segurança:** `parseInput` confere o limite e converte todo tipo do `t`. `t.Numeric({ minimum: 1 })` aceitava `-5` e entregava o texto `"-5"` com o tipo dizendo número; `t.BooleanString()` entregava `"false"`, que vale como verdadeiro num `if`; `t.Integer()` cortava `1.5` para 1; `t.Date()` entregava texto. Vale também dentro de listas e objetos, e `t.UnionEnum([1, 2])` passa a aceitar o que o formulário manda.
- (SPA) Uma página com erro mostra a tela "Algo deu errado" no lugar dela, e o menu continua funcionando. Antes o site inteiro sumia da tela (#82).
- Cabeçalho, atributos de `<html>` e `<body>`, telas de erro e página inicial são todos do projeto: mudar qualquer um não toca mais em `framework/` (#128). As páginas têm um `<main>`, também no 404 e na tela de erro, e um link para pular o menu com o teclado (#159). O modelo traz `pages/_layout.tsx`:

  ```tsx
  export const document: PageDocument = { html: { className: 'dark' } } // opcional

  export default function RootLayout({ children }: LayoutProps) {
    return (
      <>
        <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:bg-white focus:px-4 focus:py-2 focus:text-black">
          Pular para o conteúdo
        </a>
        <SiteHeader /> {/* import { SiteHeader } from '../components/SiteHeader' */}
        <main id="conteudo" tabIndex={-1} className="outline-none">{children}</main>
      </>
    )
  }
  ```
- `metadata`, `title` e `description` num `_layout.tsx` valem para as páginas de dentro: nome do site, imagem de prévia e modelo de título (`{ template: '%s | Minha loja', default: 'Minha loja' }`) são escritos uma vez só. `metadata` aceita também `icons`, `manifest` e `themeColor`: o ícone deixa de ser fixo em `/favicon.svg`, que continua sendo o padrão (#142).
- Telas client sabem onde a pessoa está e para onde vai, com quatro funções de `framework/address`: `usePathname()`, `useSearchParams()`, `useNavigating()` (barra de progresso) e `useLinkStatus()` (o link clicado mostra que está abrindo). `useParams()` vale em qualquer tela client, não só dentro de `<LivePage>` (#137).
- `RscLink` aceita os atributos de `<a>` (`onClick`, `title`, `target`, `style`...), `replace` e `scroll={false}`, e o da página que está na tela sai com `aria-current="page"`, também num menu que fica num `_layout.tsx`. `navigate()` também recebe `scroll: false`. Antes, só `className` e `aria-*` chegavam à tag (#137).
- `saveUpload(arquivo, { folder })`, de `@server/action`: grava o arquivo de um formulário na pasta de envios, com nome sorteado e extensão de uma lista fixa, e devolve o endereço (`/api/uploads/fotos/3f9c…e1.png`). O [guia de Server Actions](./LLMD/resources/server-actions.md#arquivo-no-formulário) traz o formulário inteiro: validar com `t.File`, limitar tentativas, gravar e mostrar (#120).
- `<Script>`, de `framework/Script`: script de terceiros que roda também ao chegar por um link, uma vez só, com `onLoad`, `onReady`, `onError` e `strategy="lazy"`. Um `<script>` com código dentro só roda na primeira visita (#166).
- Uma página não derruba nem pesa nas outras (#165). Cada uma é carregada por si também no build e em produção: a que falha ao ser importada responde 500 sozinha, e o build diz o arquivo de cada uma; antes o site inteiro respondia 500. O CSS de uma página só chega a quem a abre: com o Mantine numa página e o MUI em outra, a página vazia deixa de baixar o CSS dos dois.
- Biblioteca que guarda o `fetch` ao ser importada, como o cliente do Better Auth, manda o token CSRF. O `fetch` do navegador ganha o token antes de qualquer tela; antes ela recebia 400 `CSRF_TOKEN_MISSING` em produção (#162).
- Com páginas no servidor, o `dev` e o `build` avisam das rotas de `App.tsx` que não têm arquivo em `pages/`, com o arquivo a criar. Ao trocar o modo de um projeto SPA, elas viravam 404 sem aviso (#152).
- `/api-test` existe nos dois modos; antes só abria no SPA.
- Guias novos: páginas em Markdown com componentes (`.mdx`), com título no começo do arquivo e código colorido no build, em `LLMD/resources/mdx.md` (#143); e como pré-carregar a fonte própria e evitar o pulo do texto ao abrir a página, em `LLMD/reference/routing.md` (#114).
- Página montada a cada visita (de quem está logado, com `cache = false`) já vai compactada, e de uma vez, com o tamanho, quando terminou antes de sair; aos pedaços só vai a que ainda tem uma parte lenta. O servidor trabalha menos em cada visita.
- Link para página que não existe é erro de tipo (#141): `<RscLink href="/sobr">` aparece no editor, no terminal do `dev` e no `build`. Vale também em `navigate()`, `prefetch()`, `redirect()` e no `href()` dos sites com idiomas, com parâmetro (`` `/blog/${slug}` ``) e sem. Endereço de fora, `#ancora`, `/api/...` e arquivos continuam aceitos; o que só se conhece ao rodar leva `as Href`. Ligado nos projetos novos. **Num projeto atualizado nada muda**; para ligar, `TYPED_LINKS=true` no `.env`. Guia: `LLMD/reference/routing.md`.

### Regras de pedido

- Página privada, ou com `Set-Cookie`, não leva mais `CDN-Cache-Control`, `Surrogate-Control` nem `X-Accel-Expires`: um CDN os põe acima do `Cache-Control` e guardaria a página de uma pessoa. Com um `proxy` no projeto, vale para toda resposta privada.
- `/api/uploads/*` e `/api/static/*` só abrem o arquivo com o nome exato que está no disco. No Windows e no macOS, `PRIVADO/a.txt` e `privado/a.txt::$DATA` abriam `privado/a.txt`, e escapavam de uma regra para essa pasta.
- `defineProxy`, de `@core/server/proxy`: um lugar só para redirecionar, responder antes da página e pôr cabeçalhos (#140). A mesma regra vale na primeira visita, na navegação pelos links, nas Server Actions, na API e nos arquivos enviados, com o endereço já sem `.rsc` e sem o idioma. Opcional: sem `app/server/proxy.ts`, nada muda.

  ```ts
  export const proxy = defineProxy(async ({ path, redirect, next }) => {
    if (path === '/blog-antigo') return redirect('/blog', 308)
    if (path.startsWith('/painel') && !(await currentUser())) return redirect('/entrar')
    return next({ headers: { 'X-Frame-Options': 'DENY' } })
  })
  ```

  Roda antes do cache de página: quem saiu recebe o redirect, não a cópia. **Não é a permissão**: uma Server Action é aceita em qualquer endereço de página, então a conferência continua dentro da página, da ação e do componente. Guia: `LLMD/resources/request-rules.md`.

### Live Components

- As telas do modelo estão em português, com acentos: as seis demonstrações de Live (`/counter`, `/form`, `/room-chat`, `/auth`, `/ping-pong`, `/shared-counter`), a página inicial, o menu e o modo SPA (#81). As salas prontas do chat passam a se chamar Geral, Engenharia e Suporte; os ids (`general`, `engineering`, `support`) não mudaram.
- `app/client/src/lib/live-errors.ts`: `liveErrorText(codigo, texto)` e `liveErrorOf(erro)` dão a frase em português para os erros que o `@fluxstack/live` escreve em inglês ("Rate limit exceeded", "Request timeout after 10000ms"), escolhida pelo código. O texto de um erro lançado pelas suas actions é mantido (#81).
- Fechados por padrão: sem `static updatableFields`, o navegador não grava campo nenhum, nem no `initialState` (#169). O que escrever em cada classe está em "Mudanças que pedem atenção". O `CLAUDE.md` dos projetos novos passa a citar também `mountFields`, listas com `id`, `stateVersion`, `liveState` e `testLive`.
- `static updatableFields` basta para o `$field` e o `$set` gravarem: `'setValue'` não precisa mais estar em `publicActions` (#169). Só com a lista, o texto digitado sumia, e o `set` do `testLive` passava. Quem já lista `setValue` continua como estava.
- `$ready` continua `true` depois de uma action ou de um campo recusado. Antes, um formulário que desabilitava os botões com `!$ready` travava na primeira recusa. As telas do modelo e do `make:live` passam a usá-lo, e o molde muda o estado sempre por `this.state`.
- Quem perde um papel e o recebe de volta (`setRole`) vê o Live Component protegido voltar sozinho. Antes ele ficava em `AUTH_DENIED` até recarregar. Quem confere o papel é o servidor, a cada tentativa.
- Lista cujos itens têm `id` passa a trafegar por operações, sem mudar o código: `this.state.messages = [...this.state.messages, nova]` manda só a mensagem nova. Com 1.000 mensagens, acrescentar uma custa 207 bytes em vez de 93.958. Item sem `id`, lista dentro de objeto e estado de sala seguem indo inteiros.
- `liveState(Componente)` em `@server/page`: o primeiro HTML da página traz o estado atual de um Live Component `singleton`, em vez do `defaultState`. Quem abre vê só o valor de agora, e sem JavaScript também. A página que o usa fica no cache por no máximo 1 segundo. Só para singleton aberto a todos, e só há o que ler enquanto alguém está conectado; para estado que vem do banco, o guia mostra a receita com `initialState` (`LLMD/resources/live-components.md`, "The First HTML With the Current Value").
- `static stateVersion = 2` num Live Component: aumente o número no deploy que muda o tipo ou o sentido de um campo do estado. Sem isso a aba aberta, e a página recarregada por até uma hora, retomam o estado antigo e as actions quebram. Com ele, o componente monta de novo com o `defaultState`.
- Teste de Live Component sem navegador e sem porta: `testLive` de `@fluxstack/live-client/testing` liga um servidor de verdade em memória, com vários clientes, login e queda de conexão. Receita em `LLMD/resources/live-components.md`, seção "Testing".
- Sete ou mais abas do mesmo site em HTTP/1.1 (o `bun run dev`, ou produção sem HTTP/2 no proxy): as abas depois da sexta não carregavam, porque cada uma prendia uma das 6 conexões do navegador no SSE. Agora só 4 abas ficam em SSE e as outras conectam por WebSocket, sem nada para configurar.
- Limites do envio de arquivos no `.env`: `LIVE_UPLOAD_MAX_FILE_MB` (50), `LIVE_UPLOAD_USER_MB_PER_DAY` (500) e `LIVE_UPLOAD_IP_MB_PER_DAY` (500, para quem não entrou). Os padrões são os de antes; não havia como mudá-los sem editar `core/` (#136).
- Guia: atualização otimista com o `useOptimistic` do React sobre `Live.use`, sem API nova, e o equivalente em Vue (`LLMD/resources/live-components.md`, "Optimistic Updates"). Um teste mantém a receita funcionando.
- Quem está na sala (FluxStackCore/fluxstack-live#51): `static presence = true` numa `LiveRoom`, `this.$room(ChatRoom, id).presence.set({ name, typing })` no componente e `chat.$room<ChatRoom>('chat:lobby').presence` na tela. Uma entrada por pessoa, com quantas abas tiver; uma queda de até 5 segundos não aparece para ninguém; só quem está na sala recebe a lista. O chat de exemplo (`/room-chat`) mostra quem está na sala e quem está digitando, no lugar do `onlineCount` contado à mão, que somava abas e nem aparecia na tela. Quem entrou com a conta conversa com o nome dela, o mesmo em todas as abas. [Guia](./LLMD/resources/live-rooms.md#presence-who-is-in-the-room).
- `onAuthChange()` num Live Component roda depois de um login ou logout com a tela aberta, já com o `this.$auth` novo.

### Publicação

- Projeto novo traz `Dockerfile` e `.dockerignore` na raiz, para publicar direto do Git (Coolify, Railway, Render, Fly.io ou `docker build`). Os do build, em `dist/`, continuam para quem monta fora. O banco (`/app/data`) tem pasta própria, que o contêiner pode gravar. O guia novo, `LLMD/resources/deploy.md`, traz volumes, segredos, variáveis do build, memória e o que muda em cada plataforma (#148).
- `GET /api/ready` diz se o servidor consegue atender: 503 se uma conferência falhar (`ready.check('banco', () => ...)`, de `@server/ready`) ou durante o desligamento. Projeto novo com `--db sqlite` já confere o banco. `/api/health` continua dizendo só que o processo está vivo. O `HEALTHCHECK` dos dois `Dockerfile` usa `/api/ready`, na porta de `PORT`; era sempre a 3000, e com outra o contêiner ficava `unhealthy` com o site funcionando (#146).
- Aba com Live Component aberta durante um deploy: ao reconectar, ela percebe a versão nova e oferece recarregar, sem mexer no que foi digitado (#145). Se o componente quebra porque o estado mudou de formato, a tela de erro diz isso e o botão recarrega; antes dizia "Live connection interrupted", e o "Reconnect" não resolvia. As telas de erro do modelo (`LiveErrorBoundary` e `DefaultErrorFallback`) ficam em português.
- Pacote que não vem do npm (`file:`, `workspace:`, `github:`, `npm:outro@...`) e os `overrides` do projeto valem também na imagem Docker. Antes ela pedia o nome ao npm: erro 404, ou o pacote de outra pessoa com o mesmo nome.
- Troca de versão com gente no site (#145): a aba aberta antes de um deploy que pede um arquivo que não existe mais (`import()`, `React.lazy`) recarrega uma vez, na versão nova, em vez de mostrar a tela de erro. Em produção, o servidor avisa ao ligar se falta `LIVE_STATE_SECRET` ou `RSC_ACTIONS_KEY`: o que as pessoas com o site aberto perdem numa troca de versão, e o comando que gera a chave; não impede de ligar. O guia de publicação ganhou "Trocar de versão": como não perder pedidos, com ou sem proxy.
- Cabeçalhos novos em produção, em páginas, API e arquivos: `Strict-Transport-Security` (180 dias, só em visita por HTTPS) e `Cross-Origin-Opener-Policy: same-origin-allow-popups`. Mudam com `SECURITY_HSTS_MAX_AGE` e `SECURITY_COOP`. `X-Frame-Options` muda com `SECURITY_FRAME_OPTIONS` (`DENY`, `SAMEORIGIN` ou `off`): era sempre `DENY`, e um site que precisa aparecer num `<iframe>` não tinha saída (#113).

### Segurança no navegador

- `/swagger` não usa mais um CDN: a tela vem do próprio servidor, abre sem internet e com `SECURITY_CSP=padrao`. Ela passou do Scalar para a Swagger UI (o Scalar instalado traria 210 MB para `node_modules`; ela, 13 MB, e 3 MB na imagem), e as opções `SWAGGER_PERSIST_AUTH`, `SWAGGER_DISPLAY_DURATION`, `SWAGGER_ENABLE_FILTER`, `SWAGGER_SHOW_EXTENSIONS` e `SWAGGER_TRY_IT_OUT`, que o Scalar ignorava, passaram a valer.
- `SECURITY_CSP=padrao` manda uma Content-Security-Policy pronta nas páginas, em produção, certa para páginas no servidor e para o SPA; outro texto vai como está. `SECURITY_CSP_REPORT_ONLY=true` só avisa, no console do navegador, o que ela bloquearia. Desligada por padrão. Guia: `LLMD/resources/deploy.md#content-security-policy`.
- O site funciona com uma Content-Security-Policy sem `'unsafe-eval'`, com páginas no servidor e no SPA (#171). O token CSRF era posto por um código que chegava como texto e rodava com `new Function`: com essa política, todo pedido que gravava no SPA recebia 400. Agora ele entra pelo build, antes de qualquer tela, também no SPA. Política pronta em [Publicar o site](./LLMD/resources/deploy.md#content-security-policy).
- Cookie CSRF apagado com a página aberta: a próxima gravação pede outro, em vez de receber 400 até recarregar (#171).
- `CSRF_HEADER_NAME` e `CSRF_COOKIE_NAME` mudados valem também para Server Actions e para as páginas que não usam o `api` (#171).

### API

- As mensagens da API estão todas em português: login exigido, e-mail ou senha incorretos, muitas tentativas, link vencido, JSON malformado, rota que não existe e os textos dos `FluxStackError`. Antes a mesma API respondia "Usuário criado com sucesso" e "You must be logged in to access this resource." (#81). Os códigos em `error` (`Unauthenticated`, `NOT_FOUND`, `InvalidCredentials`...), que os programas comparam, não mudaram. A do token CSRF muda com o `@fluxstack/plugin-csrf-protection` 1.3.2. O 422 de entrada fora do schema diz o campo e o motivo em português (`"email: precisa ser um e-mail válido"`, e não mais `"Property 'email' should be email"`), em `error`, `summary` e em cada item de `errors`: ali o `error` sempre foi a frase, e quem decide pelo 422 usa `type`, `on` e `property`, que não mudaram.
- Todo erro sai no mesmo formato, `{ success: false, error, message? }`: também o 404, o JSON malformado, o `FluxStackError`, o 500 e a recusa de um plugin, como a do token CSRF. Antes eram cinco formatos. Nenhum campo saiu (#156).
- `FluxStackError` (`ForbiddenError`, `NotFoundError`...) lançado num `onRequest` do app sai com o status dele e no formato dos outros erros. Antes saía com 200 (#172).
- Resposta enviada aos poucos (`async function*`, `ReadableStream`): um erro no meio vai para o log e o `onError()`, e a conexão cai. Antes ninguém ficava sabendo, e quem baixava recebia metade como se fosse tudo (#157).

### Desenvolvimento

- (SPA) `bun run build` com o `bun run dev` aberto não quebra mais o `dev`. O build apagava arquivos gerados que ele usava, e só reiniciando voltava.
- A linha de comando, o log do servidor, o build, o gerador de projetos (`create-fluxstack`) e o código que `generate` e `make:plugin` escrevem estão em português, com a ajuda de todos os comandos (#81). Nomes de comandos e de opções não mudaram, e as perguntas de sim ou não aceitam `sim` e `yes`.
- Arquivo importado antes de existir: criá-lo conserta a página. Antes o erro ficava até salvar de novo quem o importa.
- MUI, Mantine e TanStack Query funcionam no dev como manda a documentação delas, com o provider na página e os componentes numa tela client, sem mexer no `vite.config.ts` (#161). O navegador recebia duas cópias da biblioteca: "MantineProvider was not found", "No QueryClient set". As bibliotecas das telas são preparadas ao ligar, estejam as telas em que pasta estiverem; antes, a primeira visita depois de instalar uma recarregava a página, e às vezes parava em `Invalid hook call`. No `vite.config.ts`, `src/live/**/*.tsx` em `optimizeDeps.entries` ficou sem uso e pode sair.
- Guia das bibliotecas mais comuns, com o que é diferente aqui: `LLMD/resources/libraries.md`. shadcn/ui, MUI, Mantine, TanStack Query, Recharts e axios são conferidos toda semana num projeto novo, no dev e em produção. Erro que vem de `next/*`, quase sempre por uma biblioteca feita para o Next, diz isso e o que procurar; antes a tela mandava instalar o `next`, ou falava do React (#168).
- O build mostra o tempo da geração de páginas, como já fazia com as outras fases (#151).
- Build mais rápido: os arquivos do navegador são compactados ao mesmo tempo, junto com a conferência de tipos, e a que procura código do servidor no navegador só refaz o caminho dos imports quando acha um erro.

### Tarefas em segundo plano

- `defineJob` recusa `timeout` acima de 24 dias (2147483 segundos), zero ou inválido, já ao ligar o servidor. Antes a tarefa era dada como presa assim que começava (#134).
- Com `--db postgres`, uma tarefa podia esperar até 1 minuto para começar, se o servidor olhasse a fila antes de a gravação chegar ao banco (#123).
- Tarefa adiada, ou em nova tentativa, que vencia no instante em que o servidor olhava a fila rodava 5 segundos depois da hora.

### Testes

- Num projeto `--db sqlite`, `runAction` cria a conta no banco dos testes. Com ela só na memória, a ação que gravava numa tabela com `REFERENCES users (id)` falharia com `FOREIGN KEY constraint failed` (#129).
- O que `saveUpload` grava num `bun test` vai para uma pasta temporária, apagada no fim, e não para `uploads/`. O projeto novo traz `bunfig.toml` e `tests/setup.ts` para isso.
- `runAction(ação, { user, args })`, de `@server/testing`, roda uma Server Action num `bun test`, com ou sem alguém logado, e devolve `{ value }`, `{ redirect }` ou `{ notFound }` (#129). O projeto novo traz um exemplo em `tests/blog.test.ts`; o guia de Server Actions tem um com dois usuários no Playwright. A mensagem de quem chama a ação direto no teste diz o que usar; antes mandava pôr `cache = false` numa página.
- `bun run check:project`: empacota o repositório, cria um projeto a partir do pacote e o usa como um dev e um visitante (tipos, testes, dev, build, produção, login, Live por SSE, envio de arquivo). Com `--docker`, faz o mesmo na imagem que o build gera e recria o contêiner para conferir que a conta e o arquivo continuam lá. Roda no CI (#133), também com `--empty` (#127), com `--db postgres`, que liga o Postgres do `docker-compose.dev.yml` do projeto (#122), e ao lado de uma pasta `fluxstack-live` (#170).

### Linha de comando

- `bunx create-fluxstack meu-app --empty` cria o projeto sem os exemplos: ficam a página inicial, o login pela API (`/api/auth`) e as rotas de saúde. Combina com `--db sqlite` e `--mode spa`, e o `upgrade` não traz os exemplos de volta. Sem a opção, nada muda (#127).
- `make:live` cria um Live Component, e `generate component`, um componente React comum. A ajuda de cada um cita o outro (#154).
- `bun run start` sem build diz para rodar o `bun run build`; antes era `Module not found "dist/index.js"` (#154).
- `create-fluxstack upgrad` pergunta se você quis dizer `upgrade`, em vez de criar um projeto com esse nome. Para criar mesmo: `create-fluxstack ./upgrad` (#154).
- `plugin:deps` acha os plugins de `plugins/`: não achava nenhum, e `install`, `list` e `check` não faziam nada. `list` diz quantos há (#154).
- Um projeto com uma pasta `fluxstack-live` ao lado não troca mais os pacotes `@fluxstack/live*` instalados pelo código dela (#170). Era um atalho de quem desenvolve o framework, e num projeto comum as páginas com Live respondiam 500 ("o pacote 'zustand' não está instalado"). O `vite.config.ts` só usa a pasta quando o `tsconfig.json` aponta para ela, o que só acontece neste repositório.

### `upgrade`

- Página de exemplo que você trocou (`pages/index.tsx`) não vira mais conflito quando o modelo também a muda: fica a sua, e o plano diz isso (#128).
- Arquivo de `app/client/src/framework/` que você mudou e a versão nova apagou vira conflito. Antes ficava no projeto sem uso, e a sua mudança sumia do site sem aviso (#128).
- Um projeto SPA não vê o que só vale para páginas no servidor, nem o contrário (#154).
- As notas mostradas são só as que valem para o projeto, em dois grupos: "Precisa fazer" e "Bom saber". Saem as que o merge já resolveu, as de um banco ou de um modo que o projeto não tem, as de versões intermediárias e as que os tipos, o build ou o servidor ao ligar acusam sozinhos (estas, só contadas). Num projeto da 1.23.2 com cabeçalho, contas, rotas e Live Components próprios, eram 67 linhas (53 no SPA) e passaram a 20 (18). A linha das sessões gravadas fora da memória, que saía cortada, aparece inteira. Cada linha de "Mudanças que pedem atenção" deste arquivo leva uma marca `<!-- upgrade: ... -->` que diz para quem ela vale; o formato está em `core/templates/upgrade-notes.ts`.
- No conflito "você mudou, a versão nova apagou", o `upgrade` diz para onde o arquivo foi (`framework/RscNav.tsx` agora é `components/SiteHeader.tsx`) e dá o comando que mostra a mudança que você tinha feito.
- No fim (e no `--dry-run`), o `upgrade` lista os Live Components do projeto sem `static updatableFields`, com o arquivo, a linha e a lista a escrever, já com os campos que as telas gravam (`$field('x')`, `$set('x')`, `initialState`) quando dá para achá-los. Com algum na lista, ele não diz "Pronto": tipos, testes e build passam, e o campo parava de gravar sem aviso. Em produção, o servidor registra a primeira recusa de cada campo (`@fluxstack/live` 0.13.0).
- Quem tinha mudado `app/server/auth/index.ts` e, no conflito, fica com o arquivo novo é avisado de que contas e sessões foram para a memória, com o `initAuth({ provider, sessionStore })` a escrever.
- Quem tem testes em Vitest (arquivo seu que importa `vitest` ou usa `@vitest-environment`) continua nele: o `upgrade` não troca mais o script `test` por `bun test`, não tira `jsdom`, `@testing-library/*` nem `@vitest/*`, e deixa os testes do modelo como eram. Antes o teste de tela falhava com `document is not defined`, sem dizer por quê.
- Os comandos de "Para desistir" apagam também as listas geradas (`auto-generated-rooms.ts`), que sobravam no `git status` do projeto de volta à versão antiga.
- Ao ligar, o servidor avisa também das `CRYPTO_AUTH_*` que ficaram no `.env` de quem não usa mais o plugin: o aviso só citava `JWT_SECRET` e `APP_SESSION_SECRET`.

### Documentação

- [Versões e suporte](./VERSIONS.md), [segurança](./SECURITY.md) e [como contribuir](./CONTRIBUTING.md) (#125): só a versão mais recente recebe correção, e uma falha de segurança se relata em particular, pelo GitHub.
- Tutorial do zero ao deploy, `LLMD/guides/tutorial.md`: um mural de recados feito com `--empty --db sqlite`, com tabela, página, formulário, login, rota da API, tempo real, teste e Docker. Cada passo foi rodado num projeto criado (#132).
- Guia para quem vem do Next.js, `LLMD/guides/vindo-do-next.md`: o que não existe aqui (só Bun, um servidor, framework copiado no projeto), o que muda de nome, o mesmo catálogo escrito dos dois jeitos e a migração em 13 passos. Os exemplos do lado FluxStack foram rodados num projeto criado e são conferidos pelos tipos a cada mudança (#150).
- Os guias ensinam um jeito só para Live Components, o dos projetos novos: estado em `this.state`, limpeza em `onDestroy()`, botões liberados com `$ready`, salas tipadas, e `mountFields` para o `initialState` que vem da página. Antes mandavam não sobrescrever `destroy()` e faziam isso nos exemplos (#132).
- De SPA para páginas no servidor, passo a passo, com a troca de cada função do React Router: `LLMD/reference/routing.md` (#131). Como desligar o estado guardado no navegador de um Live Component (`persistState: false`): `LLMD/resources/live-components.md` (#132).
- O `CLAUDE.md` e o `README.md` do projeto novo trazem os links do tutorial e do índice dos guias, e um teste falha quando um guia cita um arquivo que o projeto criado não tem, ou um arquivo de `core/` que não existe mais (#132).

## [1.25.0]

Não foi publicada: saiu junto com a 1.26.0.

### Mudanças que pedem atenção ao atualizar

- (páginas no servidor) Duas páginas no mesmo endereço (`blog.tsx` e `blog/index.tsx`, ou `[id].tsx` e `[slug].tsx` na mesma pasta) impedem o build e aparecem como erro no dev. Antes uma delas nunca abria, sem aviso. <!-- upgrade: acusa -->
- (páginas no servidor) Pasta de páginas com nome entre parênteses deixa de aparecer no endereço: `pages/(loja)/carrinho.tsx` é `/carrinho`. <!-- upgrade: saber; mudou=pages/( -->
- (páginas no servidor) `UserMenu` recebe `href`, e `RscNav`, `lang`. Quem mudou `framework/RscRoot.tsx` ou `RscNav.tsx` deve juntar as duas mudanças. <!-- upgrade: precisa; alvo=1.25.0; mudou=framework/RscRoot.tsx,framework/RscNav.tsx -->
- `<FollowLogin>` saiu: `<LiveConnection>` já acompanha o login. Tire-o de `App.tsx` (modo SPA) e do seu `entry.browser.tsx`. <!-- upgrade: precisa; usa=FollowLogin -->
- (páginas no servidor) `vite.config.ts`: copie o `clientChunks` novo. Sem ele, o cliente Live continua indo para todas as páginas. <!-- upgrade: precisa; mudou=vite.config.ts -->
- (páginas no servidor) Quem conta visitas por pedidos `.rsc` deve ignorar os que trazem o header `x-rsc-nearby`: são links que só apareceram na tela. <!-- upgrade: saber; usa=.rsc -->
- Saíram o plugin `monitoring` (`core/plugins/built-in/monitoring`), `MetricsCollector` e as variáveis dele (`ENABLE_MONITORING`, `ENABLE_METRICS`, `METRICS_*`, `PROFILING_*`, `ENABLE_ALERTS`...): não era registrado e não contava pedidos. `monitoringConfig` agora só tem `token` e `slowRequestMs`. No lugar, `/api/metrics`. <!-- upgrade: precisa; usa=monitoringConfig,MetricsCollector,built-in/monitoring; env=ENABLE_MONITORING,ENABLE_METRICS,METRICS_*,PROFILING_*,ENABLE_ALERTS -->
- `/api/metrics` e `/api/jobs` são rotas novas do modelo (`app/server/routes/monitoring.routes.ts`). Se o seu projeto já usa um desses endereços, mude um deles. Em produção respondem 403 até você definir `MONITORING_TOKEN`. <!-- upgrade: saber; frases=3 -->
- `LOG_FORMAT=json` agora vale; antes era aceito e ignorado. Se o seu `.env` já o traz, o log muda de formato. <!-- upgrade: saber; env=LOG_FORMAT -->
- Um `Error` comum lançado numa action de Live Component agora vai para o log do servidor e o `onError()`. Para o que é esperado (estoque esgotado, campo vazio), lance `LiveError`. <!-- upgrade: saber; frases=2; usa=extends LiveComponent -->
- O `bun run dev` liga `core/dev/start.ts`, que por sua vez liga o `app/server/index.ts`. Quem chama `bun --watch app/server/index.ts` direto continua funcionando, sem a tela de erro nem o terminal novos. <!-- upgrade: nunca -->
- Saiu a dependência `vite-plugin-checker`: os erros de tipo aparecem no terminal do dev, e não mais num quadro sobre a página. Tire-a do seu `package.json`. <!-- upgrade: nunca -->
- Em desenvolvimento, a mensagem e a pilha de um erro só vão para quem abre o site nesta máquina (`localhost`). Pela rede, com `HOST=0.0.0.0`, ou por um túnel, chega só o aviso, como em produção. <!-- upgrade: saber; env=HOST=0.0.0.0 -->
- `react`, `react-dom`, `react-server-dom-webpack` e `@vitejs/plugin-rsc` ficam numa versão exata: as peças das páginas no servidor podem quebrar entre versões menores do React. Não atualize uma delas sozinha. <!-- upgrade: saber -->
- Precisa do `@fluxstack/live` 0.12.2. Com um mais antigo, o `bunx tsc` acusa e as actions ficam sem métricas. <!-- upgrade: saber; alvo=1.25.0 -->

### Desenvolvimento

- Tela de erro nova: a mensagem, o trecho do arquivo original com a linha marcada, o que fazer nos erros mais comuns, a causa e só os arquivos do projeto na pilha. Um clique abre no editor, e ela some sozinha quando o arquivo é corrigido. Vale para erro de compilação, de página no servidor, de tela no navegador, de hidratação (com o que o servidor mandou e o que o navegador montou), de Server Action, de rota da API e de Live Component. Nada disso entra no build.
- Servidor que não consegue ligar (import errado, erro de escrita) mostra o motivo no navegador e volta sozinho quando o arquivo é corrigido. Antes a página dava conexão recusada.
- Página que não compila derruba só a si mesma; antes o site inteiro respondia 500.
- Com a aba aberta, um erro salvo depois de uma edição certa aparece. Antes a aba ficava na versão anterior, sem aviso, e ainda pedia `/__checker/`, que era recusado.
- Nome importado que o arquivo não exporta, e página sem `export default`, viram erro com o arquivo e a linha. Antes o React reclamava de um componente `undefined`, sem dizer onde.
- Live Components dizem no servidor por que recusaram: action fora de `publicActions`, campo fora de `updatableFields`, sala que negou a entrada.
- Terminal: endereço, tempo para ligar, uma linha por página ou chamada da API, com o motivo quando é recusada (token CSRF, campo inválido). O mesmo erro não se repete inteiro, os caminhos abrem com um clique e os avisos do Vite que não ajudam saíram. `ENABLE_REQUEST_LOGGING=false` tira as linhas dos pedidos; `VITE_LOG_LEVEL=info` traz de volta o log do Vite.
- Live Component ou sala em arquivo novo aparece sem reiniciar o dev.
- A primeira página chega antes: aberta poucos segundos depois de ligar, em 0,4 s em vez de 2,6; logo ao ligar, em 1,8 s em vez de 2,3. Depois de editar uma rota ou a configuração, a página volta em cerca de 3 s em vez de 3,8. A conferência de tipos saiu do servidor, só os ícones usados do `react-icons` são lidos, e a página começa a ser preparada assim que o servidor liga.
- Guia: `LLMD/reference/dev-errors.md`.

### Páginas

- `[[...x]].tsx`, do Next, é recusado com o que usar no lugar; era aceito e o parâmetro saía com o nome errado (#144). `title` ou `metadata` num `_layout.tsx` gera um aviso: ainda não vale para as páginas (#142).
- `refresh()` sem rede mantém a tela e avisa, com um botão para tentar de novo. Antes recarregava, e a pessoa perdia o que tinha digitado (#158).
- Grupos de rotas: a pasta `(nome)` organiza as páginas e dá a elas um `_layout` (e `_loading`, `_error`, `_not-found`) próprio, sem mudar o endereço.
- Site em vários idiomas: com `app/client/src/messages/`, cada página abre em `/sobre` e `/en/sobre`, com textos de chaves tipadas, plural, `hreflang`, canonical e sitemap de cada um. Quem abre `/` pela primeira vez vai para o idioma do navegador. Projeto de um idioma só não muda. Guia: `LLMD/resources/i18n.md`.
- `nav` aceita uma função, e `_error.tsx` recebe `lang`.
- `metadata.languages` diz em que idiomas a página existe: os outros saem do `hreflang`, do sitemap e do build. O título de "não encontrado" sai em inglês fora do português.
- `<Image>`: com `import capa from './capa.jpg?image'`, o build gera tamanhos menores em WebP, o navegador baixa o que cabe na tela e o texto não pula. A foto de teste, de 2400 px e 315 KB, virou de 17 a 72 KB, conforme a tela. Quem converte é o `sharp`, que não vem instalado: `bun add -d sharp`. Sem ele vai a original, com aviso. Guia: `LLMD/reference/routing.md`.
- Links que ficam na tela adiantam a página, se o servidor já a tiver pronta: o clique não espera mais a rede. Em 1,6 Mbps com 150 ms de atraso, a troca de página caiu de cerca de 290 para 120 a 270 ms. Nenhuma página é montada por causa disso; quem está logado, com economia de dados ou em 2G não busca nada. `prefetch={false}` desliga no link.
- Firefox: `refresh()` e o clique num link depois de gravar pela API mostram o dado novo. Ele reaproveitava por até um minuto a cópia que tinha guardado.
- F5, ou a volta de outro site, numa página enviada aos poucos mantém a rolagem; no Chrome ela ia para o topo.
- `/sobre/`, com barra no fim, mostra a mesma página que `/sobre`. Os dois dividem a cópia guardada, e quem abria com a barra deixava para os outros um canonical e um `hreflang` com ela, e o menu sem a página atual.
- `title`, `metadata`, `cache` e os outros exports de página num arquivo `'use client'` geram um aviso, e a página abre sem eles. `title` e `metadata` davam erro 500 e impediam o build; `cache` era ignorado calado.
- O cliente Live só é baixado, e a conexão só é aberta, na primeira página que o usa. As outras ficam com 83 KB de JavaScript em vez de 94, e um site sem Live não abre conexão nenhuma. A conexão continua uma só entre as páginas.

### Celular e acessibilidade

- Cabeçalho das páginas: em tela estreita ou com zoom, os links ficam numa linha só, que rola de lado, e ele sobe com a página. Antes ficava fixo e cobria 237 dos 664 px de um celular, e a tela toda com zoom de 400%. Num projeto já criado, está em `framework/RscNav.tsx`.
- `prefers-reduced-motion` vale: quem pede menos movimento não recebe rolagem suave nem animações.
- Textos cinza com contraste de pelo menos 4,5:1. Antes, `text-gray-500` e `text-gray-600` ficavam entre 2,6 e 4,2.
- Os campos têm letra de 16 px em telas de toque: com menos, o Safari do iPhone dá zoom ao focar.
- Demo de chat: as janelas de criar sala e de senha prendem o teclado, fecham com Esc e devolvem o foco (`components/Modal.tsx`); mensagens novas e erros são anunciados ao leitor de tela e não rolam mais a página inteira; dá para sair de uma sala pela lista sem mouse.
- Demos: o aviso de conexão perdida é anunciado, e os botões "+" e "-" têm nome.
- Live Components: ao voltar para a aba depois de a conexão morrer sem aviso, a tela percebe em 5 s, e não em até 2 minutos (`@fluxstack/live-client` 0.12.2).

### API

- Login: além do limite por conta, no máximo 100 senhas erradas por hora vindas do mesmo endereço, em qualquer conta (`AUTH_FAILED_LOGINS_PER_HOUR`). Antes dava para testar a mesma senha em contas sem fim. Atrás de um proxy, defina `TRUST_PROXY`, senão todos os visitantes contam como um.
- Objeto, lista e texto devolvidos por rotas da API saem compactados em produção, a partir de 1 KB: uma lista de 6,8 KB vira 0,9 KB. Continuam inteiros: `Response` montada pela rota e streams, login, bilhete do Live e token CSRF, resposta com cookie, `ETag` ou `Cache-Control: no-store`/`no-transform`, e pedidos vindos de outro site. `HTTP_COMPRESSION=false` desliga, como nas páginas.

- `throw status(403, ...)` numa rota responde 403. Virava 500 e contava como falha do servidor, também no `onError`. Um erro com `toResponse()` responde o que ele diz.
- `throw new NotFoundError(...)` responde 404. Saía 500, com os detalhes internos no corpo, porque o código dele é igual ao do Elysia; o mesmo valia para qualquer erro com `code` `PARSE` ou `VALIDATION`.
- `t.File({ type: 'image/*' })` com um arquivo de outro tipo por dentro (um texto chamado `foto.png`) responde 422 com o campo; era 500.
- Rota que devolve algo fora do próprio schema responde 500, e o erro vai para o log e o `onError` com o campo e o motivo. Antes o visitante recebia um 422, como se os dados dele estivessem errados, com o valor que o schema não deixou sair, e ninguém era avisado.

- `parseInput`: campo de arquivo em que ninguém escolheu nada conta como ausente. Com `t.Optional(t.File(...))` ele era recusado, e um arquivo obrigatório sem `type` passava vazio (#119).
- Falha do servidor em `/api/auth/login`, `/register` e `/logout` (banco fora do ar) vai para o log com o motivo, para o `onError` e para as métricas. Só se via um 500.

### Atualizar e segurança

- `upgrade` numa pasta sem `core/utils/version.ts` cita a opção `--from` (#131).
- Trocar a senha encerra também os tokens (`AUTH_DEFAULT_GUARD=token`); só as sessões paravam de valer. Os tokens criados antes desta versão valem até vencer.
- Sair apaga o cookie de sessão também com `SESSION_DOMAIN` ou `SESSION_PATH`. Ele ficava no navegador, sem dar acesso, e tirava a pessoa do cache das páginas.
- A senha do `/swagger` pode ter `:`; com ele o login nunca entrava.
- `bunx create-fluxstack@latest upgrade` atualiza um projeto já criado, a partir da 1.20: compara com a versão original, criada de novo pelo npm, e traz num branch só o que mudou. As suas mudanças, dependências e o `bun.lock` ficam; onde os dois lados mudaram as mesmas linhas, para e diz o que fazer. No fim roda tipos, testes e build. `--dry-run` mostra o plano sem escrever nada, e não é preciso ter o primeiro commit nem Git. Nos projetos novos, também `bun run cli upgrade`.
- Projeto da 1.20 à 1.23.0 que já rodou `bun run build` também atualiza: aquele build gravava a versão do app no lugar da do framework, e o `upgrade` a descobre pelos arquivos. Se errar, `--from`.
- `bun run dev` e `bun run build` avisam, uma vez por dia, de falha de segurança conhecida nas dependências, com o que atualizar. Saem da máquina só nome e versão dos pacotes que vieram do npm público. Não atrasa, não falha sem internet e não roda no `start` nem em CI; `SECURITY_CHECK=false` desliga.

### Linha de comando

- shadcn/ui: o projeto novo traz o `components.json` pronto. `bunx shadcn@latest add index button` funciona sem ajuste; não rode o `init`, que troca esse arquivo (#160).
- `create-fluxstack .`, ou com o nome terminado em `/`, recusa uma pasta que já tem arquivos do projeto. Antes trocava `.env`, `package.json` e `app/` sem perguntar. Num repositório recém-clonado, o `README.md` fica e o `.gitignore` é completado.
- Dentro de outro repositório Git, o projeto novo não cria um segundo: no commit do de fora ele viraria uma pasta vazia.
- Quando a instalação ou o primeiro commit falham, aparece o motivo. "Meu projeto ação" vira `meu-projeto-acao`.
- `generate controller` e `generate service` criam tudo o que importam, e o código de todos os modelos passa nos tipos; antes o build falhava. `--template` desconhecido e arquivos que já existem são erro.
- `plugin:add` procura de verdade falhas conhecidas do plugin; o `npm audit` de antes falhava sempre. Sem terminal, `plugin:add` e `plugin:remove` pedem `--skip-confirmation` em vez de sair com 0 sem fazer nada.
- `bun run dev:frontend` com páginas no servidor diz o que usar; antes ligava e respondia 404 em tudo.
- Projeto novo grava `APP_NAME`: `GET /api` dizia `fluxstack-app` em todos.

### Tarefas em segundo plano

- `after(fn)`, de `@server/background`, roda depois de a resposta sair, em rota, Server Action, página e action de Live Component. Um erro vai para o log e o desligamento espera.
- `defineJob()`, também de `@server/background`: tarefa com novas tentativas, hora marcada (`delay`, `at`), repetição por cron (`every`) e uma de cada vez (`single`). Fica no SQLite nos projetos com `--db sqlite`, e volta depois de uma queda ou de um deploy; sem banco fica na memória, e o servidor avisa que ela se perde ao reiniciar.
- `GET /api/jobs` mostra as que falharam e `POST /api/jobs/:id/retry` manda uma de novo. Guia: `LLMD/resources/background-jobs.md`.

### Acompanhar em produção

- Todo pedido tem um id, no header `X-Request-Id`, no log e nos erros. Com `TRUST_PROXY`, vale o que o proxy mandar.
- Texto escrito no navegador não cria linhas falsas no log: só o começo de cada registro fica na margem, e o resto vai recuado. O log dos Live Components passa pelo mesmo `logger`, também em JSON.
- O 401 das rotas com `auth()` aparece no log de pedidos; antes não ia para log nenhum.
- `GET /api/metrics` no formato do Prometheus: pedidos e tempos por rota, página e action de Live Component, sempre pelo padrão da rota.
- Rota, página ou action acima de `SLOW_REQUEST_MS` (1 s em produção) vai para o log.
- `onError()`, de `@core/server/monitoring`, recebe todo erro inesperado do servidor, para mandar ao Sentry ou outro serviço. Guia: `LLMD/resources/monitoring.md`, com um exemplo de OpenTelemetry.

### Corrigido no dev e no build

- Docker: o banco SQLite e os arquivos recebidos sumiam a cada troca do contêiner. O `docker-compose.yml` gerado agora os guarda em volumes, e a imagem cria as pastas com o dono certo. **Quem já publicou com o compose antigo** deve copiar o banco para fora antes de trocar: `docker compose cp fluxstack:/app/data ./copia`.
- `bun run dev` com a porta ocupada termina com o erro. Antes ficava vivo, segurando a porta do Vite. No Linux ele também não via o outro servidor, quando `localhost` tem dois endereços.
- O primeiro build depois de apagar um Live Component não falha mais por tipo; antes só o segundo passava.
- Página vazia ou sem `export default`: o build e o dev dizem o arquivo e o que falta, em vez de "status 500".
- Apagar a pasta `app/server/live` não impede mais o servidor de ligar.
- `STATIC_UPLOADS_DIR` vale também para gravar os arquivos enviados pelo Live. Antes eles iam para `uploads/`, e o endereço dava 404 (#147). **Se você já definia a variável,** mova para a pasta dela o que ficou em `uploads/`.
- Resposta que ficava 30 s sem enviar nada (relatório, IA, exportação) era cortada, e o log dizia 200. Agora são 120 s, e `SERVER_IDLE_TIMEOUT` muda (até 255; 0 desliga).
- Com `--db sqlite`, gravar não espera mais o disco com o servidor parado: de 5,9 para 0,01 ms por gravação num Linux. Numa queda de energia, as últimas gravações podem se perder; se só o processo cair, não.
- O resumo do build conta os arquivos do navegador; dizia sempre 0.

## [1.24.0]

Não foi publicada: saiu junto com a 1.26.0.

### Mudanças que pedem atenção ao atualizar

- **Como atualizar:** `bunx create-fluxstack@latest upgrade` (veja [Updating an existing project](./README.md#updating-an-existing-project)). Trocar só a pasta `core/` não basta: esta versão também muda `config/`, `vite.config.ts`, `package.json` e, em `app/`, `client/src/framework/`, `client/src/live/` e `server/{auth,cache,live,routes}/`. <!-- upgrade: nunca -->
- Projeto criado antes de outubro de 2026 e nunca atualizado: confira se `react-server-dom-webpack` está na 19.3.1 ou mais nova. As anteriores têm falhas graves conhecidas do React. `bun update react react-dom react-server-dom-webpack @vitejs/plugin-rsc` e refaça o build. <!-- upgrade: nunca -->
- Saíram `core/utils/errors/middleware.ts` e `handlers.ts` (`errorMiddleware`, `fullErrorHandlingMiddleware`, `EnhancedErrorHandler`...): nada os usava, e o middleware não tratava os erros das rotas. Quem responde aos erros é o framework, com o status e a mensagem de cada `FluxStackError`. <!-- upgrade: precisa; usa=errorMiddleware,fullErrorHandlingMiddleware,EnhancedErrorHandler,utils/errors/middleware,utils/errors/handlers -->
- Número fora da faixa no `.env` impede o servidor de iniciar, com o nome da variável e o que ela aceita: `SESSION_LIFETIME`, `AUTH_BCRYPT_ROUNDS` (4 a 31), `AUTH_TOKEN_TTL`, `AUTH_RATE_LIMIT_*`, `AUTH_REGISTRATIONS_PER_HOUR`, `MAX_REQUEST_BODY_BYTES` e `SHUTDOWN_TIMEOUT_MS`. Antes ele iniciava e o login parava de funcionar. <!-- upgrade: acusa -->
- Apague `SWAGGER_ENABLED=true` do `.env` para `/swagger` fechar em produção: ele passa a ficar desligado lá, mas **o `.env` de projetos anteriores já traz essa linha**, que o liga. Com `SWAGGER_AUTH_ENABLED=true` e sem senha o servidor não inicia: antes a página ficava aberta. <!-- upgrade: precisa; env=SWAGGER_ENABLED=true,SWAGGER_AUTH_ENABLED=true -->
- `TRUST_PROXY` conta os proxies a partir do fim do `X-Forwarded-For`. Antes valia o primeiro IP, que o visitante escreve como quiser, e isso burlava o limite de tentativas de login. Com dois proxies seguidos (Cloudflare e nginx), use `TRUST_PROXY=2`. <!-- upgrade: precisa; env=TRUST_PROXY=true -->
- Corpo de pedido acima de 10 MB é recusado com 413; `MAX_REQUEST_BODY_BYTES` muda. O limite era 128 MB. <!-- upgrade: saber -->
- O 422 traz `error`, `property`, `summary` e `errors`, em JSON também quando o schema tem mensagem própria. Em produção ele devolvia o corpo enviado, com a senha, e não dizia o campo. <!-- upgrade: saber; usa=422 -->
- Live Components (`@fluxstack/live` 0.12.1): upload só chega a um componente com `static upload`. Antes, qualquer visitante publicava arquivos em `/api/uploads`. <!-- upgrade: precisa; usa=useLiveUpload,LiveUpload,useChunkedUpload -->
- Live Components: o `initialState` do navegador só preenche os campos de `updatableFields`; antes preenchia qualquer um. Para aceitar outro campo só ao montar, declare `static mountFields = ['username']`. <!-- upgrade: nunca -->
- Live Components: o endereço do arquivo enviado já vem como `/api/uploads/...`. Remova o `fileUrlResolver` que acrescentava `/api`. <!-- upgrade: precisa; usa=fileUrlResolver -->
- (páginas no servidor) Páginas: `params` já vem decodificado. `/tag/promo%C3%A7%C3%A3o` dá `promoção`; antes vinha codificado e a busca por um slug com acento falhava. Ao montar um endereço com o valor (`revalidatePath`, `redirect`, links), use `encodeURIComponent`. Remova o `decodeURIComponent` feito à mão: num texto com `%`, como `100%`, ele agora lança erro. <!-- upgrade: precisa; usa=decodeURIComponent,encodeURIComponent,revalidatePath -->
- (páginas no servidor) Páginas: `/apicultura`, `/api-docs` e outros nomes que só começam com `/api`, `/swagger`, `/src` ou `/node_modules` agora podem ser páginas. Uma rota GET do Elysia que comece com `/api`, como `/api-v2`, continua valendo. <!-- upgrade: nunca -->
- (páginas no servidor) Formulário de Server Action sem resposta do servidor: a promessa não rejeita mais; a tela fica como está, com um aviso e o botão "Enviar de novo". Chamada direta da ação, sem formulário, continua rejeitando. <!-- upgrade: saber; usa=use server -->
- (SPA) Em produção, rota de `/api` ou arquivo que não existe responde 404; antes vinha o `index.html` com 200. <!-- upgrade: saber -->
- (páginas no servidor) `vite.config.ts` ganhou `clientChunks` no plugin do RSC. Em projeto já criado, copie essa linha para cada página baixar só o próprio JavaScript. <!-- upgrade: precisa; alvo=1.24.0; mudou=vite.config.ts -->
- Avise quem usa o site, se as sessões ficam fora da memória (arquivo, banco, Redis): as que foram guardadas por versões anteriores deixam de valer, e as pessoas entram de novo. <!-- upgrade: precisa; mudou=app/server/auth/; usa=sessionStore,SessionManager( -->
- A sessão vence depois de `SESSION_LIFETIME` (2 h) **sem uso**, e não mais 2 h depois do login; `SESSION_MAX_LIFETIME` (7 dias) é o limite mesmo em uso. Para o comportamento antigo, ponha os dois com o mesmo valor. <!-- upgrade: saber -->
- `getAuthManager().registerProvider('memory', provider)` agora impede o servidor de iniciar: passe o provider em `initAuth({ provider })`. O nome interno virou `'users'`, e um nome que ninguém usa deixaria as contas na memória sem aviso. `SESSION_DRIVER`, que só aceitava `memory`, saiu. <!-- upgrade: precisa; usa=registerProvider( -->
- Saiu `core/testing` (`setupFluxStackTests`, `createMockLogger`, `createMockServiceContext`): nada o usava, e ele importava o Vitest em todo projeto. <!-- upgrade: precisa; usa=core/testing,setupFluxStackTests,createMockLogger,createMockServiceContext -->
- Projetos novos testam com `bun test`, e não mais com o Vitest, que roda no Node e não abre `bun:sqlite`. Num projeto já criado, o `upgrade` troca o script `test` e os testes do modelo, a menos que você tenha testes seus em Vitest (arquivo que importa `vitest` ou usa `@vitest-environment`): aí fica tudo como estava. Para mudar depois: `"test": "bun test"` no `package.json` e, no `bunfig.toml`, `[test]` com `root = "./tests"`; os testes que só importam de `vitest` passam sem mudança. <!-- upgrade: nunca -->
- Live Components: se você já registrava um provider seu com a conta do site, pode apagá-lo. Se ele tem `authorizeRoom` ou `authorizeAction`, registre-o antes de `new SessionLiveAuth()` em `app/server/index.ts`: essas regras são lidas só do primeiro. `<LiveComponentsProvider>` escrito à mão deve virar `<LiveConnection>` (`framework/LiveConnection.tsx`), senão a página abre outra conexão, anônima. <!-- upgrade: precisa; usa=registerAuthProvider,LiveComponentsProvider -->
- Atualize servidor e navegador juntos: abas abertas na versão anterior precisam recarregar para voltar a entrar depois de um logout. <!-- upgrade: saber -->
- `@fluxstack/plugin-crypto-auth` não vem mais instalado, e `cryptoAuthConfig` saiu de `@config`. Para usar: `bun run cli plugin:add @fluxstack/plugin-crypto-auth` e `.use(cryptoAuthPlugin)`. Num projeto existente que não usa o plugin, apague de `config/index.ts` as linhas que o citam. <!-- upgrade: precisa; usa=plugin-crypto-auth,cryptoAuthConfig -->
- O cookie `XSRF-TOKEN` das páginas passa a ser `SameSite=Strict` (era `Lax`), como o da rota, e `CSRF_*` vale para os dois. Atrás de um proxy com HTTPS, use `TRUST_PROXY=true` para ele sair com `Secure`. `app/client/src/framework/csrf.ts` deixou de existir: ao atualizar, copie também `entry.rsc.tsx`, `run-action.tsx` e `call-action.ts`. <!-- upgrade: precisa; mudou=framework/entry.rsc.tsx,framework/run-action.tsx,framework/call-action.ts,framework/csrf.ts; env=TRUST_PROXY=true -->
- Live Components: `$sync()` agora rejeita quando o servidor recusa um campo ou não há componente montado; chame dentro do `try` da action. `$unmount()` e `autoMount: false` passam a valer de verdade: o componente só monta com `$mount()`. <!-- upgrade: precisa; usa=$sync(,autoMount,$unmount( -->

- `bun run build` confere os tipos e falha com erro de tipo; antes ele passava. O tsc roda junto com o resto: o primeiro build leva de 10 a 20 s a mais, e os seguintes 1 a 2 s. Para gerar mesmo assim: `--skip-type-check` ou `BUILD_TYPE_CHECK=false`. Projeto antigo: rode `bunx tsc --noEmit` antes de atualizar. <!-- upgrade: acusa -->
- O build falha se uma tela importa um valor de `app/server/`, `config/` ou de um módulo do Bun/Node. Antes ele passava, e o código ia para o navegador com o SQL e os segredos que tivesse. A mensagem diz quem importou e o que fazer. Live Components, `import type` e ações `'use server'` continuam valendo. <!-- upgrade: acusa -->

### Erros mais claros

- Falta de `'use client'`: o build e a tela do dev dizem o arquivo, a linha e o que escrever. Antes era "useState is not a function".

### Salas

- Sala nova funciona em produção só com o arquivo em `app/server/live/rooms/`. Antes ela funcionava no dev e, sem ser posta à mão em `rooms/index.ts`, faltava em produção sem aviso. A lista antiga pode ser apagada; se ficar, continua valendo.

### Formulários e demos

- O texto digitado chega ao servidor antes da action chamada em seguida, ao sair da página e depois de uma queda. Antes sumia, ou ia para a sala aberta depois.
- Demo de login: o botão Logout desloga. Ele só reconectava, e a conexão entrava de novo com o mesmo token.
- Demo de chat: o que se digita enquanto a mensagem anterior é enviada não some mais, a mensagem que falhou volta ao campo e os erros do servidor aparecem na tela.
- `make:live`: os modelos `form` e `chat` aceitam o que se digita (o servidor recusava os campos), e as telas geradas vêm com `'use client'`.
- Demo de chat: "voltar" no celular volta para a lista de salas.
- Demo de formulário: "Clear" esvazia também o campo que acabou de ser editado.

### Contas

- **Quem entra no site está logado nos Live Components**, em SSE, HTTP e WebSocket: `this.$auth.session` traz a conta, e `static auth = { roles: ['admin'] }` usa os papéis de `getRoles()`. Sair, encerrar a sessão ou trocar a senha vale na hora em todas as abas abertas; depois de mudar um papel, chame `accountChanged(userId)`. Antes era preciso escrever um provider e um token.
- `create-fluxstack --db sqlite`: contas e sessões guardadas em SQLite, sem nada para instalar. Quem entrou continua logado depois de um deploy. Para outro banco, `initAuth({ provider, sessionStore })`.
- `processSingleton` (`@core/utils/process-singleton`) cria uma conexão por processo, que páginas, Server Actions e rotas compartilham.
- A sessão renova com o uso, e trocar a senha encerra as sessões da pessoa nos outros aparelhos, sem código no app. `getSessionManager().endAll(userId)` encerra todas.

### Segurança e estabilidade

- Porta ocupada impede o servidor de ligar, com `EADDRINUSE`. Antes ele subia junto com o outro, e o antigo podia continuar respondendo. Para dividir a porta de propósito (Linux), `SERVER_REUSE_PORT=true`.
- `getLiveServer()` alcança o servidor dos Live Components também em Server Actions, onde `liveServer` é `null`.
- Nome, e-mail e senha têm tamanho máximo (80, 200 e 72) nas rotas de conta e em `login()`/`register()`, como já era em `/entrar`. Um e-mail de megabytes ficava na memória a cada tentativa de login.
- O cache em memória tem teto de 32 MB (`CACHE_MAX_BYTES`), além do de 10.000 entradas: endereços inventados numa página dinâmica levavam o processo a gigabytes.
- Sessões e tokens em memória saíram do cache das páginas, que ao encher deslogava as pessoas. Cada usuário fica com até 20 sessões ou tokens abertos (`AUTH_MAX_SESSIONS_PER_USER`; 0 = sem teto): ao passar, o mais antigo dele sai. Antes, uma conta entrando sem parar derrubava a sessão de todos.
- `revokeAllTokens()` alcança também os tokens de logins simultâneos, e quem sai enquanto a sessão está sendo gravada não volta a ficar logado.
- `cache.increment()` conta chamadas simultâneas e mantém o prazo da chave; antes, cem juntas somavam 1 e o prazo se esticava ou sumia.
- Sair ou trocar de usuário vale na hora para os Live Components já abertos: quem não passa mais em `static auth` é desmontado.
- Uma promessa rejeitada sem `catch` não derruba mais o servidor: vai para o log com a pilha. Uma exceção solta desliga em ordem e sai com código 1.
- No SIGTERM, os pedidos em andamento terminam antes de o processo sair (até `SHUTDOWN_TIMEOUT_MS`, 8 s), e as conexões do Live são encerradas. Antes, cada deploy cortava tudo no meio.
- `bun dist/index.js` roda sempre em produção. Sem `NODE_ENV`, ligava os tokens de demonstração.
- Se um plugin quebra em `onRequestValidation`, o pedido é recusado com 500; antes passava sem conferência.
- HEAD responde o mesmo status e headers do GET, com o tamanho do corpo quando ele é conhecido; antes era sempre 200.
- Modelo: `/api/users` pede login e cada IP cria até 20 contas por hora (`AUTH_REGISTRATIONS_PER_HOUR`), com até dez tentativas para cada uma; e-mail em uso não gasta a cota. Atrás de um proxy, defina `TRUST_PROXY`: sem ele todos os visitantes têm o IP do proxy e dividem os limites de cadastro. `register()` devolve `{ ok, user }` ou `{ ok: false, retryAfter? }`, como `login()`.
- Erros vão para o log com a pilha e a causa.
- `CSRF_SIGNED=true` funciona: as páginas emitiam um token sem assinatura, e todo envio feito com ele era recusado. Não é preciso mudar nada no app.
- O cookie do CSRF sai com `Secure` atrás de proxy TLS; nas páginas, ignorava `TRUST_PROXY` e `CSRF_SECURE`.

### Linha de comando

- `--opcao=valor` funciona (`--port=4000`, `--type=counter`); era ignorado, e `--dry-run=true` gravava os arquivos.
- Opção desconhecida ou valor inválido é erro, com sugestão, e `--help` mostra a ajuda de qualquer comando. Todo erro sai com código 1.
- `generate` e `make:plugin` recusam nome com `/` ou `..`, que gravava fora do projeto.

### Arquivos

- Arquivo público com espaço ou acento no nome abre em produção; dava 404 em `/api/static`, `/api/uploads` e no que vem de `app/client/public`.
- No Windows, o nome curto de um arquivo (`ENV~1`) não alcança mais um `.env` que esteja em `public/`.
- `If-Modified-Since` com a data que o servidor mandou responde 304 em `/api/static` e `/api/uploads`.

### Páginas

- **Página por pessoa:** com `export const cache = false`, o render enxerga `currentUser()`, cookies e a busca do endereço (`@server/page`), com `redirect()` e `notFound()`. Ela nunca é guardada, e sai da tela quando a pessoa sai, em qualquer aba. Sem essa linha, `currentUser()` no render continua sendo erro, agora com a mensagem do que fazer.
- Deploy com o site aberto em outra aba: a página nova é aberta por inteiro, com o JavaScript novo. Antes aparecia "Algo deu errado" até a pessoa dar F5, ou o componente antigo rodava calado. Um formulário já aberto mostra a resposta da ação e um aviso para recarregar; se a ação não existe mais, o texto fica na tela.
- Arquivo com acento em `pages/` (`preços.tsx`) e parâmetro com cara de arquivo (`/tags/next.js`, fora da raiz) abrem; antes davam 404.
- `/%61dmin` leva a `/admin` com 308: um endereço por página, sem outra escrita que escape da regra de um proxy.
- Dev: salvar um server component, ou criar e apagar uma página, atualiza a aba aberta. Com erro de sintaxe a tela mostra a mensagem; antes todas as páginas respondiam "Cannot GET".
- Uma rota `POST` do Elysia no mesmo endereço de uma página volta a ter preferência sobre o formulário sem JavaScript; com endereço fixo ela era ignorada.
- `PageProps<'blog/[slug]'>` e `RouteParams<'blog/[slug]'>`: com o caminho do arquivo, só passam os params que existem. Sem ele, tudo como antes.
- Leitores de tela são avisados da troca de página, e o link da página atual no menu tem `aria-current`. `RscLink` aceita atributos `aria-*`.
- Modo SPA: um link abre a página nova no topo, e o `index.html` do modelo está em `pt-BR`.

- Página lenta ou formulário dentro de `<LivePage>` aparece sem JavaScript: a página gerada no build e a que fica no cache têm tudo no lugar. Antes ficavam para sempre em "Conectando ao Live…" para quem estava sem ele, buscadores inclusive. Quem chega antes de haver cópia guardada continua recebendo a página aos poucos.

- `export const metadata`: título, descrição, canonical, prévia em redes sociais, robots e idioma da página, fixos ou calculados dos params. `title` e `description` soltos continuam valendo. `APP_URL` completa os endereços e `APP_LANG` muda o `<html lang>`, que era sempre `pt-BR`.
- `/sitemap.xml` e `/robots.txt` automáticos, com as páginas do menu e as de `staticParams`; `addSitemapPaths()` acrescenta outros endereços. `nav = false` e `robots: 'noindex'` ficam de fora. Arquivo em `public/` ou rota sua tem preferência; `RSC_SITEMAP=false` desliga.
- Export com nome quase certo numa página (`titel`, `metdata`) gera aviso no dev e no build.
- Dev: rota do Elysia fora de `/api` (`/webhook`, `/feed.xml`) responde, como em produção; antes dava 404 do Vite até entrar em `VITE_EXCLUDE_PATHS`.
- O CSS do modelo não pede mais a fonte Inter, que nunca foi enviada: só a via quem a tinha instalada. Para usar uma fonte sua, veja "Fontes" em `LLMD/reference/routing.md`.

### Desempenho

- Cada página baixa só os seus client components; antes baixava os de todas. Nas páginas do modelo sem Live, 114 KB viraram 91 KB.
- Páginas, JS e CSS saem compactados (br ou gzip) em produção, e o navegador guarda por um ano os arquivos de `/assets/` que o build gera com um código do conteúdo no nome (os que você põe em `app/client/public/assets/`, por uma hora). No modo SSR, que é o padrão, saíam inteiros e eram conferidos a cada visita; no SPA, o cache de um ano não reconhecia os nomes que o Vite gera. `HTTP_COMPRESSION=false` deixa a compactação com o proxy.
- `If-None-Match` reconhece o ETag que o nginx enfraquece ao compactar: a página que não mudou volta a responder 304.

### Linha de comando

- `plugin:remove` não quebra mais o projeto: enquanto algum arquivo importa o plugin, diz quais e não remove nada. Antes, remover o crypto-auth, que vinha instalado, derrubava dev, build e a própria CLI.
- `create-fluxstack` sem terminal (CI, Docker, agente de IA) cria o projeto com SSR em vez de sair com 0 sem criar nada. Sem nome, com `--mode` errado ou com a pasta já existente, sai com 1 e diz o motivo.
- `make:plugin` recusa nome que começa com número (gerava código inválido) e sai com 1. `plugin:deps clean`, que não fazia nada, saiu.
- Os guias citados nos arquivos do projeto novo são links: apontavam para pastas que ele não tem.

## [1.23.2]

- `@fluxstack/live` 0.11.1: a conexão que cai logo depois de entrar numa sala volta dentro dela.
- Chat do modelo: entrar e sair rápido de uma sala a deixava marcada como aberta sem o componente estar nela, e clicar de novo não fazia nada.

## [1.23.1]

- Imagem Docker de um projeto novo com cerca de 160 MB (SSR) ou 135 MB (SPA), e a deste repositório de 560 MB para 207 MB: `bun run build` escreve em `dist/package.json` só as bibliotecas que o servidor pronto importa, nas versões exatas do build.
- Num projeto criado, `bun run build` não troca mais a versão do framework pela do app em `core/utils/version.ts`.
- O servidor de produção não importa mais o `vite` ao ligar: ele não precisa estar instalado, e a imagem Docker pode levar só as bibliotecas usadas.
- O registro de requisições e os hooks de resposta recebem o status certo de `status(422, …)` e de `set.status` por nome; antes vinha 200.
- Projeto criado vem com `vitest.config.ts` e um teste de exemplo; antes `bunx vitest run` não encontrava teste nenhum.

## [1.23.0]

Páginas renderizadas no servidor com cache e Server Actions, tipagem completa, auditoria de segurança e transportes novos do Live.

### Mudanças que pedem atenção ao atualizar

- `/api/rooms/*` e `/api/live/stats` respondem 403 em produção sem `LIVE_API_TOKEN`. Antes, qualquer um publicava em qualquer sala.
- `DELETE /api/users/:id` devolve o erro em `error`, como as outras rotas; antes vinha em `message`.
- Produção não inicia com `JWT_SECRET`/`APP_SESSION_SECRET` no valor padrão, até a 1.25; a 1.26 não os exige.
- `context.body` só é preenchido para plugins com `requestBody: true`; use `await context.readBody()`.
- ESLint deu lugar ao Biome: `bun run lint` e `bun run format`.
- Vite 8, Vitest 5 e TypeScript 6.
- `bun run build` apaga a saída anterior antes de começar (`BUILD_CLEAN=false` mantém).
- `context.handled = true` no `onError` de um plugin não troca mais o erro por `OK` com status 200: a resposta continua sendo a do erro.
- Saíram opções que não tinham efeito: `appRuntimeConfig`, `AUTH_DEFAULT_PROVIDER`, `PLUGINS_AUTO_DISCOVER`, `PLUGINS_DISCOVER_*`, `PLUGINS_DIR`, `BACKEND_PORT`, `flux build --production` e `flux generate --path`.

### Páginas

- Cache de página por invalidação: `cache = { tags }`, `revalidateTag()` e `revalidatePath()`; a cópia nova fica pronta antes do próximo visitante. Dados com as mesmas tags em `cached()`. Guia: `LLMD/resources/page-cache.md`.
- Server Actions: funções `'use server'` em `<form action>`, com e sem JavaScript; a página volta atualizada na mesma resposta. Guia: `LLMD/resources/server-actions.md`. Exemplos: comentários do blog e `/entrar`.
- `_layout`, `_loading`, `_error` e `_not-found` por pasta; `notFound()` e `redirect()`.
- Páginas geradas no `bun run build`, inclusive dinâmicas com `staticParams`.
- `RscLink` busca a página antes do clique, e a primeira visita sai aos poucos.
- Live Components no HTML inicial: `<LivePage>` renderiza o estado inicial no servidor. O que se digita antes de o JavaScript carregar é mantido.

### API

- `/swagger` documenta todas as rotas: descrição, parâmetros, cada resposta, CSRF e autenticação. O botão de teste já envia o token CSRF. Textos em `config/system/swagger.config.ts`.
- `PUT /api/users/:id` e `GET /api/auth/session`.
- Com `AUTH_DEFAULT_GUARD=token`, o registro devolve o `token`, como o login.
- Pedido com `Authorization: Bearer` e sem cookie dispensa o token CSRF (webhooks, apps).

### Live Components

- Transportes SSE e HTTP (long-polling), além de WebSocket (`@fluxstack/live` 0.11). Padrão: SSE, com queda para HTTP. `VITE_LIVE_TRANSPORT=websocket` dá a menor latência.
- Reconexão sem limite por padrão (`VITE_WS_MAX_RECONNECT_ATTEMPTS` limita).
- O envio por SSE/HTTP não depende mais de `CSRF_EXCLUDE_PATHS`.

### Segurança

- Limite de tentativas de login vale para tentativas simultâneas; uma enxurrada delas não apaga as sessões de quem está logado; o tempo de resposta não revela quais e-mails têm conta.
- `DevAuthProvider` (tokens fixos de admin) nunca liga em produção; projetos gerados herdam a trava.
- CORS reflete só a origem permitida (`Vary: Origin`); preflight correto.
- Requisição com sessão ou `Authorization` nunca entra no cache compartilhado de páginas.
- O IP do cliente só vem de `X-Forwarded-For` com `TRUST_PROXY=true`, e só se for um IP.
- `/api/static` e `/api/uploads` recusam arquivos ocultos, e HTML enviado por usuário é baixado, não aberto.
- Senha de sala no `LiveRoomChat` passa a ser checada; `activeRoom` e `username` não são mais graváveis pelo cliente.
- `createGuard`, `createRateLimit` e `createMiddleware` protegem de fato as rotas (os hooks não saíam da instância).
- O `.env` não entra mais na imagem Docker gerada em `dist/`; o `docker-compose.yml` o lê ao rodar.

### Corrigido

- Imagem Docker: o servidor não subia por falta de permissão para criar `public/`; a pasta `public/` agora vai na imagem. Sem permissão de escrita, o servidor avisa e continua.
- `bun run dev` no Linux: a página abria sem CSS nem JavaScript quando o Vite escutava só em IPv6 (`::1`).
- O `.gitignore` dos projetos criados ignora `app/client/dist` e `.live-stubs`: iam para o Git, e o `bun run lint` depois de um build acusava milhares de erros.
- Login com cookie de sessão vencido no navegador entrava em loop; login por Server Action não gravava cookie com `AUTH_DEFAULT_GUARD=token`.
- Links de arquivos enviados (`/api/uploads/*`) davam 404.
- Log de requisições inclui páginas, recusas e erros.
- `flux plugin:add`, `plugin:remove`, `plugin:list` e `plugin:deps` recebiam nome e opções errados; comando que falha agora sai com código diferente de 0.
- `flux dev --port` e `--frontend-port` passam a valer.
- `flux generate route` cria um arquivo que compila e responde, sem sobrescrever `routes/index.ts`; o template `auth`, que não compilava, saiu. O template `page` cria a página em `app/client/src/pages/`.
- `flux plugin:add` e `plugin:list` não prometem mais carregar o plugin sozinhos: indicam o `.use()`.
- `getErrorMessage()` do Eden lê o campo `error` das respostas da API.
- Em desenvolvimento, várias páginas abertas juntas logo após iniciar podiam responder 500.
- Vazamento de memória por requisição respondida por plugin; `x-request-timing-key` não vai mais nas respostas.

### Desempenho

- Pipeline de requisição: ~2,5k → ~8,6k req/s em rotas simples (p50 19 ms → 3 ms), medido no backend em produção.

### Projeto

- Tipagem completa: nenhum `any` em `core/` e `app/`; configs com valor padrão nunca são `undefined`.
- `create-fluxstack` e `flux create` usam o mesmo gerador, com escolha entre SSR e SPA.
- Removido o script `build:exe`, que chamava um comando inexistente.

## [1.19.0] - 2026-04-11

### Major Refactor: Plugin System Extracted to `@fluxstack/plugin-kit`

The plugin system (manager, registry, executor, discovery, dependency
manager, module resolver, types) has been extracted from `core/plugins/`
into the new standalone package `@fluxstack/plugin-kit`. This is the
same playbook we used for `@fluxstack/live` in 1.16.0 — implementation
lives in the lib, `core/plugins/` is now a thin re-export shim layer
for backwards compatibility with existing `@core/plugins/*` imports.

**Impact:** ~3,300 lines of plugin system implementation deleted from
the app, `core/plugins/` went from 9 runtime files (4017 lines) to
2 thin shims (types.ts + index.ts, ~200 lines combined). Single
source of truth for plugin types and runtime is now
`@fluxstack/plugin-kit`.

### Breaking Changes

- **Auto-discovery removed from `PluginManager.initialize()`** (plugin-kit 0.4.0).
  The old code called `readdir('node_modules')` and `readdir('plugins')`
  at startup to discover plugins. This silently broke in production
  bundles where those directories don't exist, and prevented bundlers
  from statically including plugin code. Host apps must now register
  plugins explicitly via `framework.use(pluginObject)`. Dev and prod
  are now identical; the bundler can tree-shake.

- **`PluginManager` constructor requires `settings` and `clientHooks`**
  explicitly. These used to be read from the full config / imported
  as module-level singletons. Now they're injected:

  ```ts
  new PluginManager<FluxStackConfig>({
    config: fullConfig,
    settings: fullConfig.plugins,
    logger: pluginLogger,
    clientHooks: { register: (...) => pluginClientHooks.register(...) },
    app: this.app,
  })
  ```

- **`FluxStack.Plugin` generic over `TConfig`**. The legacy form
  (no generic) still works and defaults to `unknown`. FluxStack's
  shim specializes to `Plugin<FluxStackConfig>`.

- **Plugin classes discouraged, object literals are canonical**.
  All built-in plugins and `@fluxstack/plugin-csrf-protection` use
  `export const xxxPlugin: Plugin = { name, setup, ... }`. The
  `class X implements Plugin` form is retired from the generators
  but still technically accepted at runtime (it implements the
  same interface).

### Added

- **`@fluxstack/plugin-kit`** — new npm package. Types + runtime
  for the plugin system. Published at 0.4.0 as of this release.
  Used by FluxStack app and external plugin packages alike.
- **`tests/integration/framework/registered-plugins.test.ts`** (10 tests)
  — end-to-end verification that the four plugins registered via
  `framework.use()` in `app/server/index.ts` actually inject their
  hooks at runtime. Catches the class of bug where plugin objects
  are registered but no hook actually fires (the exact failure
  mode of the old auto-discovery in prod bundles).
- **Static plugin registration everywhere**. `app/server/index.ts`
  now imports `csrfProtectionPlugin` from `@fluxstack/plugin-csrf-protection`
  directly and registers via `.use()`. Same pattern as the built-ins.
- **Startup banner reads from the PluginRegistry**. The banner line
  `Plugins (N): ...` now lists exactly what `framework.getPluginRegistry().getAll()`
  returns, instead of relying on each plugin manually pushing itself
  to `globalThis.__fluxstackPlugins`. Backwards compatible — the old
  global is still read as a fallback.
- **`@fluxstack/sdk` deprecated on npm** with a message pointing
  users to `@fluxstack/plugin-kit`. The SDK was a static copy of
  plugin types + a duplicate of `@fluxstack/config`; both have
  canonical sources now.
- **`make:plugin` CLI** generates plain object literal plugins
  importing from `@fluxstack/plugin-kit`. Identifier generation
  fixed: `my-plugin` → `myPlugin` (not `myPluginPlugin`).

### Changed

- **`@fluxstack/live` family bumped** from `^0.6.0` to `^0.7.1`.
  Ships three follow-up bug fixes: opt-in `includeSelf` on `$room`
  proxy emit (#15), `deepAssign` clones plain objects to break
  external aliasing (#13), fail-loud protocol framing + telemetry (#7).
- **`create-fluxstack` README template**: removed the `loggerPlugin`
  example (that plugin was deleted), replaced class-based plugin
  example with object literal, added a hook reference table.
- **`plugins/README.md` template**: rewritten to reflect the static
  `.use()` model. Explicitly calls out that plugins are NOT
  auto-discovered. Points at `@fluxstack/plugin-csrf-protection`
  as the living reference implementation.
- **Bundle prod size** grew from ~2.46 MB to ~3.34 MB because
  `@fluxstack/plugin-csrf-protection` is now statically included.
  Before, it was dynamically loaded via `readdir('node_modules')`
  and the bundler couldn't see it.
- **Vite plugin startup banner label fixed** — `| Vite: embedded`
  only shows in development now. In production the vite plugin
  runs in static-fallback mode (serving `dist/client/`) and doesn't
  actually run a Vite dev server, so the label was misleading.

### Removed

- **6934 lines of dead test code** across 24 test files. Orphaned
  tests under `core/**/__tests__/*` never ran (vitest config was
  `include: tests/**/*.test.ts`) and 14 of 18 were broken on
  import when run directly. Also deleted 5 `describe.skip`'d test
  suites under `tests/` with abandoned TODOs pointing at APIs
  that were refactored away (Eden Treaty, ProjectCreator). Plus
  `vitest.config.live.ts`, an orphan config pointing at a
  directory that doesn't exist anymore.
- **`core/plugins/{manager,registry,executor,discovery,dependency-manager,module-resolver,config}.ts`**
  deleted from FluxStack app. Implementation lives in
  `@fluxstack/plugin-kit` now. `core/plugins/types.ts` and
  `core/plugins/index.ts` kept as thin shim barrels that re-export
  from the lib and specialize `<TConfig>` against `FluxStackConfig`.
- **Deprecated `configSchema` and `defaultConfig` fields** from the
  Plugin interface. Were marked `@deprecated` and had no call sites.
  Plugins use `@fluxstack/config` for declarative config instead.
- **`loggerPlugin`** — old built-in plugin that was already absent
  from the real codebase but still referenced in generated templates.
  Template references removed.

### Validation

- Typecheck (`bunx tsc --noEmit -p tsconfig.api-strict.json`) holds
  at the 60 pre-existing errors baseline throughout every step —
  zero regression across all four phases of the extraction.
- Full test suite: 42 test files, 652 passing, 5 skipped (all
  intentional individual `it.skip` TODOs).
- Dev and prod both show `Plugins (4): swagger, live-components,
  csrf-protection, vite` in the startup banner — identical output.

## [1.16.0] - 2026-03-13

### Major Refactor: Extract Live Components to Monorepo

Live Components code has been extracted from `core/` into standalone npm packages under the `@fluxstack/live` scope. This reduces the framework core by ~11,000 lines and allows the Live system to be versioned and published independently.

### Changed

- **Live Components are now npm packages**: `@fluxstack/live`, `@fluxstack/live-client`, `@fluxstack/live-react`, `@fluxstack/live-elysia`
- `core/server/live/` reduced from full implementation to thin re-exports from `@fluxstack/live` and `@fluxstack/live-elysia`
- `core/client/` reduced from full implementation to re-exports from `@fluxstack/live-client` and `@fluxstack/live-react`
- Vite config now includes source aliases for `@fluxstack/live`, `@fluxstack/live-client`, and `@fluxstack/live-react` (frontend dev uses TypeScript source directly)
- Tests migrated to v0.3.0 API: `setLiveComponentContext` DI pattern replaces `vi.mock`, async flush for `WsSendBatcher`
- CI Bun version updated to 1.3.2

### Added

- Typed LiveRoom demos: `LivePingPong`, `LiveSharedCounter` with dedicated Room classes (`ChatRoom`, `CounterRoom`, `DirectoryRoom`, `PingRoom`)
- `PingPongDemo.tsx`, `SharedCounterDemo.tsx` — new frontend demo components
- `LLMD/resources/live-binary-delta.md` — binary delta codec documentation
- `plugins/*/bun.lock` added to `.gitignore`
- Bundler now logs stdout/stderr on build failure for CI debugging

### Removed

- `core/server/live/ComponentRegistry.ts`, `WebSocketConnectionManager.ts`, `StateSignature.ts`, `LiveRoomManager.ts`, `RoomEventBus.ts`, `RoomStateManager.ts`, `FileUploadManager.ts`, `LiveComponentPerformanceMonitor.ts`, `LiveDebugger.ts`, `LiveLogger.ts` — moved to `@fluxstack/live`
- `core/server/live/auth/` — moved to `@fluxstack/live`
- `core/server/live/__tests__/` — moved to `fluxstack-live` monorepo
- `core/client/LiveComponentsProvider.tsx`, `Live.tsx`, `LiveDebugger.tsx` — moved to `@fluxstack/live-react`
- `core/client/hooks/useLiveComponent.ts`, `useRoom.ts`, `useRoomProxy.ts`, `useLiveDebugger.ts`, `useChunkedUpload.ts`, `useLiveChunkedUpload.ts`, `AdaptiveChunkSizer.ts`, `state-validator.ts` — moved to `@fluxstack/live-client`
- `core/build/vite-plugin-live-strip.ts` — moved to `@fluxstack/live`
- `LiveDebugger` UI and exports (removed entirely, not extracted)
- `LiveChat` and `LiveTodoList` demo components (replaced by new typed demos)
- `ChatDemo.tsx`, `TodoListDemo.tsx`, `LiveDebuggerPanel.tsx` — replaced by new demos
- `workspace.json` — stale config referencing non-existent `./packages/*`

### Fixed

- Bun bundler failing on Linux CI with `"Could not resolve: @fluxstack/live"` — caused by `"bun"` export condition in `@fluxstack/live@0.3.0` pointing to non-existent `src/` (fixed in `@fluxstack/live@0.3.1`)
- `live-components-generator.ts` basename extraction bug
- Vite aliases made conditional for CI compatibility

---

## [1.14.0] - 2026-02-15

### Security

- Harden Live Components against critical vulnerabilities: action whitelist enforcement, state prototype pollution guard, WebSocket message size limits, rate limiting
- Add `$private` server-only state with `TPrivate` generic for type-safe private data
- `ExtractActions` type now respects `publicActions` whitelist
- Harden static-files plugin with security headers, path traversal protection, streaming support

### Added

- **Live Component Debugger**: draggable floating window for real-time component inspection with rooms tab, collapsible JSON tree, settings panel (font size, compact mode, word wrap)
- Server-controlled debug activation (`DEBUG_LIVE` env var, defaults to `false`)
- Live component logs forwarded to debug panel as `LOG` events
- Two-channel logging architecture (LiveLogger for structured logs)
- Dynamic favicon and page title that change per route
- FluxStack logo in navbar with route-based hue shift and Live Docs button
- Mobile responsive layout with floating logo and adaptive sizing

### Fixed

- Prevent LiveDebugger from being imported in client-side bundle
- Normalize path separators in static file serving on Windows
- Handle undefined type from reactive config with nullish coalesce
- `setValue` added to `LiveForm.publicActions` to enable `$field()` sync
- Preserve active tab when selecting component in debugger
- Stop click propagation on expanded event details

### Changed

- Static-files plugin refactored to use Bun-native APIs instead of Node `fs`
- Debug config read from FluxStack config system instead of raw env vars
