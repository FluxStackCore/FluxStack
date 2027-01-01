# Imagem de produção montada a partir do repositório: `docker build -t meu-app .`
# Guia por plataforma: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/deploy.md
# Para montar fora daqui e enviar só o resultado, o build escreve outro em dist/.

# false: SPA, sem render no servidor
ARG RSC_ENABLED=true

# ===== Monta =====
FROM oven/bun:1.4-alpine AS builder
WORKDIR /app

# Só muda quando uma dependência muda: as próximas montagens aproveitam a instalação.
COPY package.json bun.lock* bunfig.toml* ./
# O que o `bun patch` guarda, se você o usa
COPY patches* ./patches/
RUN if [ -f bun.lock ]; then bun install --frozen-lockfile; else bun install; fi

COPY . .

# O que o build usa. O .env não entra na imagem: passe com `--build-arg APP_URL=https://...`.
# Todo VITE_* seu precisa de uma linha aqui; ao rodar, já é tarde. Segredo, nunca: fica gravado na imagem.
ARG RSC_ENABLED
ARG RSC_PRERENDER
ARG APP_URL
ARG APP_LANG
ARG VITE_LIVE_TRANSPORT
# false: não confere os tipos, que pedem memória. Use se o CI já confere.
ARG BUILD_TYPE_CHECK
RUN bun run build && mkdir -p public app/client/dist dist/app/server/db

# Só as bibliotecas que o servidor pronto importa (o build escreve a lista em dist/package.json)
RUN mkdir /runtime && cp -r dist/package.json dist/vendor /runtime/ && cd /runtime && bun install --production

# ===== Roda =====
FROM oven/bun:1.4-alpine AS runner
WORKDIR /app

ARG RSC_ENABLED
ENV NODE_ENV=production PORT=3000 RSC_ENABLED=$RSC_ENABLED
# Segredos entram ao rodar (`--env-file` ou os da plataforma), nunca na imagem. Para ninguém perder a tela aberta
# numa troca de versão: LIVE_STATE_SECRET e RSC_ACTIONS_KEY.

# data: banco SQLite. uploads: arquivos recebidos. Monte um volume em cada uma, ou somem com o contêiner.
RUN addgroup -g 1001 -S fluxstack && \
    adduser -S fluxstack -u 1001 -G fluxstack && \
    mkdir data uploads logs && chown fluxstack:fluxstack /app data uploads logs

COPY --from=builder --chown=fluxstack:fluxstack /runtime/node_modules ./node_modules
COPY --from=builder --chown=fluxstack:fluxstack /app/dist ./dist
COPY --from=builder --chown=fluxstack:fluxstack /app/package.json ./
# Arquivos do navegador, render das páginas e páginas geradas no build (vazia no modo SPA: ficam em dist/)
COPY --from=builder --chown=fluxstack:fluxstack /app/app/client/dist ./app/client/dist
# Migrações, aplicadas ao ligar (vazia sem banco)
COPY --from=builder --chown=fluxstack:fluxstack /app/dist/app/server/db ./app/server/db
# Arquivos servidos em /api/static
COPY --from=builder --chown=fluxstack:fluxstack /app/public ./public
COPY --from=builder --chown=fluxstack:fluxstack /app/config ./config

USER fluxstack
EXPOSE 3000

# Pronto para receber visitas, e não só ligado: ver app/server/ready.ts
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD bun -e 'fetch("http://127.0.0.1:" + (process.env.PORT || 3000) + "/api/ready").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))'

CMD ["bun", "dist/index.js"]
