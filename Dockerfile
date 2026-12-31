# FluxStack Production Dockerfile
# Multi-stage build for optimized production image

# =====================================
# Stage 1: Builder
# =====================================
FROM oven/bun:1.4-alpine AS builder

WORKDIR /app

# Copy package files and install all dependencies (including dev)
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# Copy source code
COPY . .

# Build the application
RUN bun run build && mkdir -p public

# Só as bibliotecas que o servidor pronto importa (o build escreve a lista em dist/package.json)
RUN mkdir /runtime && cp dist/package.json /runtime/ && cd /runtime && bun install --production

# =====================================
# Stage 2: Production Runner
# =====================================
FROM oven/bun:1.4-alpine AS runner

WORKDIR /app

# Set production environment
ENV NODE_ENV=production
# Em produção o boot FALHA sem JWT_SECRET e APP_SESSION_SECRET não-default.
# Passe-os em runtime (docker run -e / secrets do orquestrador), nunca na imagem.
ENV PORT=3000

# Create non-root user for security
RUN addgroup -g 1001 -S fluxstack && \
    adduser -S fluxstack -u 1001 && \
    mkdir uploads logs && chown fluxstack:fluxstack /app uploads logs

# Runtime dependencies
COPY --from=builder --chown=fluxstack:fluxstack /runtime/node_modules ./node_modules

# Copy built application from builder stage
COPY --from=builder --chown=fluxstack:fluxstack /app/dist ./dist
COPY --from=builder --chown=fluxstack:fluxstack /app/package.json ./
# Assets, render RSC e páginas geradas no build
COPY --from=builder --chown=fluxstack:fluxstack /app/app/client/dist ./app/client/dist

# Arquivos servidos em /api/static
COPY --from=builder --chown=fluxstack:fluxstack /app/public ./public

# Copy config directory (required for runtime configuration)
COPY --from=builder --chown=fluxstack:fluxstack /app/config ./config

# Switch to non-root user
USER fluxstack

# Expose application port
EXPOSE 3000

# Pronto para receber visitas, e não só ligado: ver app/server/ready.ts
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD bun -e 'fetch("http://127.0.0.1:" + (process.env.PORT || 3000) + "/api/ready").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))'

# Start the application
CMD ["bun", "dist/index.js"]
