# Publicar o site

## Qual Dockerfile usar

| Arquivo           | Quando                                                                             | Como                                       |
| ----------------- | ---------------------------------------------------------------------------------- | ------------------------------------------ |
| `Dockerfile`      | A plataforma monta a partir do Git, ou você não quer instalar o Bun para publicar   | `docker build -t meu-app .`                |
| `dist/Dockerfile` | Você já rodou `bun run build` (no CI, por exemplo) e envia só a pasta `dist/`       | `cd dist && docker compose up -d --build`  |

`dist/` não vai para o Git. O da raiz instala, monta e fica só com o necessário. Versione o `bun.lock`: sem ele, a imagem
pode instalar versões diferentes das suas.

## Numa máquina sua, com Docker

```bash
docker build -t meu-app --build-arg APP_URL=https://meusite.com .
docker run -d --name meu-app -p 3000:3000 --restart unless-stopped \
  -v dados:/app/data -v envios:/app/uploads \
  --env-file .env.production meu-app
```

Na frente, um proxy com HTTPS (Caddy, nginx) e `TRUST_PROXY=true`: em produção o cookie de login só vale em HTTPS.

## Sem Docker

Rode `bun run build` e leve a pasta `dist/` para o servidor. Lá, dentro dela:

```bash
bun install --production   # os poucos pacotes que não cabem no build
bun index.js
```

Sem a instalação, o site liga e algumas páginas podem responder 500: o servidor lista no log o que falta, e `/api/ready`
responde 503.

## O que configurar em qualquer plataforma

| O quê               | Valor                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| Porta               | A de `PORT`; 3000 se ninguém definir. Com `PORT=0`, uma livre, que aparece no terminal e em `serverConfig.server.port` |
| Pronto para visitas | `/api/ready`. É por ele que a plataforma decide se a versão nova entra ([detalhes](./monitoring.md#pronto-para-receber-visitas)) |
| Processo vivo       | `/api/health`                                                                                                  |
| Volumes             | `/app/data` (banco SQLite) e `/app/uploads` (arquivos recebidos). Com Postgres, [só o segundo](#com-postgres)     |
| Segredos            | Variáveis da plataforma, nunca na imagem nem no Git: o `.env` fica fora dos dois                                 |
| E-mail das contas   | `APP_URL` ao rodar e o `mailer` de `app/server/auth/mail.ts` ([Contas](./account-emails.md))                          |
| Tempo para parar    | Mais que `SHUTDOWN_TIMEOUT_MS` (8 s), para os pedidos em andamento terminarem                                    |

**A plataforma só aceita um volume?** Monte-o em `/app/data` e defina `STATIC_UPLOADS_DIR=data/uploads`.

**O volume precisa aceitar gravação.** O servidor não roda como root (usuário 1001). Um volume do Docker já nasce certo; uma pasta da
máquina ou o disco de uma plataforma pode ser do root. Com `--db sqlite`, isso aparece logo: `/api/ready` responde 503, e o motivo está no
log.

## Com Postgres

Projeto criado com `--db postgres`: contas, sessões e tarefas ficam no banco de `DATABASE_URL`, e o servidor não guarda nada
disso em disco.

| O quê | Valor |
| --- | --- |
| `DATABASE_URL` | Segredo da plataforma, com o endereço do banco de produção. O do `.env` do projeto é o do `docker-compose.dev.yml`, só para desenvolver |
| Volumes | Só `/app/uploads`. `/app/data` é do SQLite e fica vazio |
| Conexões | `DATABASE_POOL_MAX` (10) por servidor. Some todos, mais o que você usa à mão, e fique abaixo do limite do plano do banco |
| Ordem de subida | O banco antes do site. Sem ele o servidor não liga, e a plataforma tenta de novo |
| Build | Só precisa alcançar o banco se alguma página de endereço fixo o lê: ver [Variáveis que são do build](#variáveis-que-são-do-build) |
| Cópia de segurança | [Do banco](./database.md#cópia-de-segurança-no-postgres), e não mais de um arquivo |

**Na mesma máquina**, o `docker-compose.yml` que o build gera em `dist/` já traz o Postgres, com volume, e o site espera por ele. Só falta
a senha, no `.env` do projeto (o build o copia para `dist/.env`) ou direto no `dist/.env` do servidor:

```bash
POSTGRES_PASSWORD=...   # só letras e números: openssl rand -hex 24
```

Sem ela, o `docker compose up` para e pede. Ela é gravada quando o banco é criado, na primeira subida: trocá-la depois só no `.env` não
muda a do banco. O banco não publica porta: só o site o alcança, pela rede do compose. Para uma consulta à mão:
`docker compose exec postgres psql -U app app`.

**Com um banco gerenciado** (Neon, Supabase, RDS), o do compose não sobe. No mesmo `.env`, no lugar da senha:

```bash
MANAGED_DATABASE_URL=postgres://usuario:senha@host:5432/banco
POSTGRES_REPLICAS=0
```

No compose, o `DATABASE_URL` do `.env` não vale: ele é o do desenvolvimento, e `localhost` ali seria o próprio contêiner. Fora do compose
(`docker run`, plataformas), o endereço de produção continua em `DATABASE_URL`.

**Mais de um servidor** no mesmo banco funciona para login, sessões, limite de tentativas e tarefas (cada uma roda uma vez; ver
[Vários servidores](./database.md#vários-servidores-no-mesmo-banco)). Continuam por processo, como na
[troca de versão](#trocar-de-versão): salas e Live Components, `revalidateTag` com o cache na memória, e os arquivos de
`/app/uploads`, que precisam de um volume compartilhado. Para ligar os Live Components de um aos dos outros:
[Vários servidores](./several-servers.md).

## Content-Security-Policy

Diz ao navegador de onde ele pode aceitar script, estilo, imagem e conexão. Vem desligada, porque depende dos serviços que o seu site
usa. Para ligar, no ambiente do servidor (vale ao rodar, sem novo build):

```bash
SECURITY_CSP=padrao
SECURITY_CSP_REPORT_ONLY=true # primeiro só avisa, no console do navegador; sem esta linha, bloqueia
```

`padrao` aceita só o próprio site, e serve ao projeto novo com tudo que o framework faz:

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'self'
```

Para acrescentar um serviço de fora (fontes, analytics, imagens), copie essa linha, ponha o endereço dele e mande a política inteira:
`SECURITY_CSP="default-src 'self'; script-src 'self' 'unsafe-inline' https://analytics.com; ..."`.

- Com páginas no servidor, `script-src` precisa de `'unsafe-inline'`: o conteúdo da página vai em `<script>` no HTML, que é igual para todos
  e fica em cache. Ela barra script de outro site, mas não um `<script>` que alguém consiga escrever na sua página. Com
  `RSC_ENABLED=false`, `padrao` já sai sem ele; na sua, tire-o.
- `style-src` pode ficar sem `'unsafe-inline'`: as telas do framework não precisam dele. O que a política bloqueia é o `style={...}` dos
  seus componentes no HTML do servidor, e a prévia desfocada do `<Image>`, que vai do mesmo jeito.
- Só vai no HTML, em produção. Vale também em `/swagger`, que não busca nada fora do seu servidor.
- Uma `Content-Security-Policy` posta por uma [regra de pedido](./request-rules.md) vale no lugar desta: use para uma página que precisa de outra.
- Se o proxy também manda uma, as duas valem juntas, e o navegador bloqueia o que qualquer uma proibir. Deixe uma só.
- Nenhum código chega ao navegador como texto: o que os plugins mandavam assim (`clientHooks.register`) saiu na 1.27.0, e o servidor diz ao ligar qual plugin ainda tenta.

## Variáveis que são do build

O que o navegador recebe é gravado no build. Definir só ao rodar não muda nada. O `Dockerfile` já aceita, com `--build-arg`:
`APP_URL`, `APP_LANG`, `VITE_LIVE_TRANSPORT`, `RSC_ENABLED`, `RSC_PRERENDER` e `BUILD_TYPE_CHECK`. Para um `VITE_*` seu, acrescente uma linha
`ARG VITE_MINHA` ao lado delas. `APP_URL` e `APP_LANG` valem também ao rodar: defina nos dois.

Argumento de build fica gravado na imagem: nunca passe um segredo assim.

O build monta as páginas de endereço fixo e **não vê o volume**, então encontra um banco vazio. Página que lê o banco precisa de
`export const prerender = false`, ou use `RSC_PRERENDER=false`.

## Memória do build

A conferência de tipos é o que mais pede memória e pode derrubar a montagem num servidor pequeno. Se o CI já confere
(`bunx tsc --noEmit`), monte com `--build-arg BUILD_TYPE_CHECK=false`.

## Trocar de versão

### Com um proxy que espera (o caminho recomendado)

Parar a versão antiga e ligar a nova leva um ou dois segundos. Quem chega nesse intervalo não precisa ver erro: o Caddy segura o pedido até
o servidor voltar.

```
meusite.com {
  reverse_proxy app:3000 {
    lb_try_duration 30s
    lb_try_interval 100ms
  }
}
```

`lb_try_duration` precisa ser maior que a sua troca inteira, do `docker stop` ao `/api/ready` da nova. Medido com 8 visitantes e a troca de
um contêiner: com 30 s, nenhum pedido perdido em três trocas de 2 a 4,4 s; com 10 s, uma troca que levou 16 s, numa máquina ocupada, perdeu
6; sem as duas linhas, a troca sempre perde. Só o Caddy foi medido. Quem já estava com um pedido em andamento termina: o servidor espera por ele antes de sair.

### Sem proxy, em Linux: uma versão liga antes de a outra parar

1. Uma vez, na máquina: `sysctl -w net.ipv4.tcp_migrate_req=1` (Linux 5.14 ou mais novo).
2. Ligue as duas com `SERVER_REUSE_PORT=true`, na mesma porta.
3. Espere a nova dizer no log que está no ar.
4. Mande `SIGTERM` à antiga: ela termina o que tem e sai.

Medido com 8 visitantes, seis trocas de cada jeito: com o passo 1, nenhum pedido perdido; sem ele, de 1 a 5 em cerca de 2.500, porque o
Linux corta as conexões que a antiga ainda não tinha aceitado.

Por alguns segundos as duas atendem na mesma porta. Uma visita pode receber a página de uma e pedir o JavaScript à outra, que não o
tem. Por isso a receita do proxy, em que isso não acontece, vem primeiro.

Enquanto as duas convivem, com o mesmo SQLite ou o mesmo Postgres:

| Funciona nas duas                                       | Não funciona                                                                      |
| ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Login, sessões e limite de tentativas                    | Salas e Live Components: cada processo tem os seus                                |
| Tarefas: cada uma roda uma vez, a agendada também       | Tarefas na fila da memória: a agendada roda nas duas                              |
| `revalidateTag` com `FileCacheDriver` na mesma pasta     | `revalidateTag` com o cache na memória: vale só no processo que chamou            |
|                                                         | Live por SSE ou HTTP: o envio pode cair no processo que não tem a conexão         |

Se a versão nova muda uma tabela grande ao ligar, a antiga fica sem gravar até a mudança acabar (no Postgres, só nessa tabela).

### O que vê quem está com o site aberto

| A pessoa                                     | O que acontece                                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Clica num link                               | A página abre por inteiro, já na versão nova                                                          |
| Está numa tela com Live Component            | Reconecta sozinha, e um aviso oferece recarregar. Com `LIVE_STATE_SECRET`, volta de onde estava; sem ele, do começo. Se o tipo de um campo do estado mudou, [veja abaixo](#o-estado-de-um-live-component-mudou-de-formato) |
| Envia um formulário que já estava aberto     | Funciona. Se a ação usa um valor capturado da página, precisa de `RSC_ACTIONS_KEY`                    |
| Abre algo carregado só na hora (`import()`)  | O arquivo não existe mais: a página recarrega uma vez, na versão nova                                |
| Está logada                                  | Continua, se as sessões ficam no banco (`--db sqlite` ou `--db postgres`)                             |

Gere cada chave uma vez (`openssl rand -base64 32`) e guarde nas variáveis do servidor. Em produção, ele avisa ao ligar se faltar
uma. Com `RSC_ACTIONS_KEY` só ao rodar, e não no build, as páginas prontas do build são montadas de novo ao ligar.

### O estado de um Live Component mudou de formato

A aba aberta continua com o JavaScript antigo até ser recarregada. Se a versão nova muda o tipo de um campo, a tela antiga recebe um
valor que não entende e aquele componente pode quebrar: no lugar dele aparece "O site foi atualizado", com o botão de recarregar. O
resto da página fica como estava, mas o que a pessoa digitava dentro dele se perde. Para ninguém ver isso:

- acrescente um campo com outro nome (`filtros`, e não outro tipo para `filtro`), e tire o antigo num deploy seguinte;
- se mudar o tipo mesmo assim, suba o [`stateVersion`](./live-components.md#stateversion-when-a-deploy-changes-what-a-field-holds):
  sem ele, nem recarregar resolve.

Aba aberta numa versão do FluxStack anterior à 1.26 não tem o aviso nem esse botão: precisa ser recarregada à mão, uma última vez.

## Plataformas

O que vem da documentação de cada uma está sem teste nosso: confira ao publicar.

| Plataforma     | Testado                              | O que muda                                                                                                      |
| -------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| VPS com Docker | **sim**, com troca do contêiner      | O comando acima                                                                                                 |
| Coolify        | não                                  | Build pack *Dockerfile*, *Ports Exposes* 3000 e os dois volumes em *Persistent Storage*. Monta na própria máquina: veja a memória |
| Railway        | não                                  | Acha o `Dockerfile` sozinho e passa as variáveis aos `ARG`. O volume é do root: a documentação manda definir `RAILWAY_RUN_UID=0` |
| Render         | não                                  | *Language: Docker*. As variáveis do serviço chegam também como `ARG`. *Health Check Path*: `/api/ready`. |
| Fly.io         | não                                  | `fly.toml` abaixo. Um volume por máquina, e por isso uma máquina só com SQLite; com `--db postgres`, o banco é à parte |

Com volume, Railway e Render param a versão antiga antes de ligar a nova: o site fica fora do ar por alguns segundos.

```toml
# fly.toml
kill_timeout = 15

[env]
  STATIC_UPLOADS_DIR = "data/uploads"

[build.args]
  APP_URL = "https://meusite.com"

[http_service]
  internal_port = 3000
  force_https = true

[[http_service.checks]]
  path = "/api/ready"
  interval = "15s"
  timeout = "5s"
  grace_period = "20s"

[[mounts]]
  source = "dados"
  destination = "/app/data"
```
