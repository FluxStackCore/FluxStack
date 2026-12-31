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

## O que configurar em qualquer plataforma

| O quê               | Valor                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| Porta               | A de `PORT`; 3000 se ninguém definir                                                                             |
| Pronto para visitas | `/api/ready`. É por ele que a plataforma decide se a versão nova entra ([detalhes](./monitoring.md#pronto-para-receber-visitas)) |
| Processo vivo       | `/api/health`                                                                                                  |
| Volumes             | `/app/data` (banco SQLite) e `/app/uploads` (arquivos recebidos)                                                 |
| Segredos            | Variáveis da plataforma, nunca na imagem nem no Git: o `.env` fica fora dos dois                                 |
| Tempo para parar    | Mais que `SHUTDOWN_TIMEOUT_MS` (8 s), para os pedidos em andamento terminarem                                    |

**A plataforma só aceita um volume?** Monte-o em `/app/data` e defina `STATIC_UPLOADS_DIR=data/uploads`.

**O volume precisa aceitar gravação.** O servidor não roda como root (usuário 1001). Um volume do Docker já nasce certo; uma pasta da
máquina ou o disco de uma plataforma pode ser do root. Com `--db sqlite`, isso aparece logo: `/api/ready` responde 503, e o motivo está no
log.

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

## Plataformas

O que vem da documentação de cada uma está sem teste nosso: confira ao publicar.

| Plataforma     | Testado                              | O que muda                                                                                                      |
| -------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| VPS com Docker | **sim**, com troca do contêiner      | O comando acima                                                                                                 |
| Coolify        | não                                  | Build pack *Dockerfile*, *Ports Exposes* 3000 e os dois volumes em *Persistent Storage*. Monta na própria máquina: veja a memória |
| Railway        | não                                  | Acha o `Dockerfile` sozinho e passa as variáveis aos `ARG`. O volume é do root: a documentação manda definir `RAILWAY_RUN_UID=0` |
| Render         | não                                  | *Language: Docker*. As variáveis do serviço chegam também como `ARG`. *Health Check Path*: `/api/ready`. |
| Fly.io         | não                                  | `fly.toml` abaixo. Um volume por máquina, e por isso uma máquina só com SQLite                                    |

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
