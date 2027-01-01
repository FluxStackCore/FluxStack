import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'path'
import { existsSync, readFileSync } from 'fs'
import { clientConfig } from './config/system/client.config'
import { fluxstackVitePlugins } from './core/build/vite-plugins'
import { actionKeyExpression } from './core/plugins/built-in/rsc/action-key'

// Root directory (vite.config.ts is in project root)
const rootDir = import.meta.dirname

// RSC (React Server Components) — modo PADRÃO do FluxStack. Adiciona os 3
// ambientes (rsc/ssr/client) ao Vite e o Elysia dirige o handler RSC
// (serverHandler:false = plugin não instala middleware próprio). Paths dos
// entries relativos ao `root` do Vite (app/client).
// Para SPA puro: RSC_ENABLED=false no ambiente.
const RSC_ENABLED = process.env.RSC_ENABLED !== 'false'

// When using bun-linked @fluxstack/live-* packages locally, point Vite at the
// TypeScript source instead of pre-built dist. This ensures a single React
// context (no dual-instance problem) and gives us HMR for the library code.
// In CI or when the sibling repo doesn't exist, resolve from node_modules.
const liveMonorepoRoot = resolve(rootDir, '../fluxstack-live/packages')
// Só no repositório do framework, cujo tsconfig.json aponta para lá: num projeto criado, uma pasta vizinha com esse nome não é dele.
const hasLocalLiveMonorepo =
  existsSync(resolve(liveMonorepoRoot, 'core/src/index.ts')) &&
  readFileSync(resolve(rootDir, 'tsconfig.json'), 'utf8').includes('../fluxstack-live/')

const liveAliases: Record<string, string> = hasLocalLiveMonorepo
  ? {
      '@fluxstack/live-react': resolve(liveMonorepoRoot, 'react/src/index.ts'),
      '@fluxstack/live-client': resolve(liveMonorepoRoot, 'client/src/index.ts'),
      '@fluxstack/live': resolve(liveMonorepoRoot, 'core/src/index.ts'),
    }
  : {}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    // FluxStack internal plugins (live-strip, tsconfig-paths)
    ...fluxstackVitePlugins(rootDir),
    // RSC plugin ANTES do react() — quando ligado, ele gerencia os ambientes.
    // Entries com caminho ABSOLUTO: no dev relativo ao root funciona, mas no
    // `vite build` o rollup resolve relativo ao cwd e não acha — absoluto cobre os dois.
    ...(RSC_ENABLED
      ? [
          (await import('@vitejs/plugin-rsc')).default({
            serverHandler: false,
            // Um arquivo por client component, para cada página baixar só os seus. Os do framework estão em todas,
            // menos o do Live: ele traz o cliente da conexão.
            clientChunks: ({ normalizedId }) =>
              /^src\/framework\/(?!Live)/.test(normalizedId) ? 'framework' : normalizedId,
            // Cifra o que uma Server Action captura de um server component.
            defineEncryptionKey: actionKeyExpression(),
            entries: {
              rsc: resolve(rootDir, 'app/client/src/framework/entry.rsc.tsx'),
              ssr: resolve(rootDir, 'app/client/src/framework/entry.ssr.tsx'),
              client: resolve(rootDir, 'app/client/src/framework/entry.browser.tsx'),
            },
          }),
        ]
      : []),
    react(),
    tailwindcss(),
  ],

  root: resolve(rootDir, 'app/client'),

  // Servidores ao mesmo tempo na mesma pasta (e2e) precisam de caches separados:
  // um regrava as dependências do outro e o navegador recebe 504.
  ...(process.env.VITE_CACHE_DIR ? { cacheDir: resolve(rootDir, process.env.VITE_CACHE_DIR) } : {}),

  // Aliases são lidos do tsconfig.json pelo plugin vite-tsconfig-paths

  resolve: {
    dedupe: ['react', 'react-dom', 'react/jsx-runtime'],
    alias: liveAliases,
  },

  optimizeDeps: {
    // Dev: lidas ao ligar. As telas ('use client') e as bibliotecas das páginas entram sozinhas (core/dev/client-packages.ts).
    entries: [RSC_ENABLED ? 'src/framework/entry.browser.tsx' : 'index.html'],
    // Exclude linked packages from dep optimization when aliased to source
    exclude: hasLocalLiveMonorepo ? ['@fluxstack/live', '@fluxstack/live-client', '@fluxstack/live-react'] : [],
  },

  server: {
    port: clientConfig.vite.port,
    host: clientConfig.vite.host,
    strictPort: clientConfig.vite.strictPort,
    open: clientConfig.vite.open,
    allowedHosts: clientConfig.vite.allowedHosts, // VITE_ALLOWED_HOSTS

    // Allow Vite to serve files outside the client root (needed for monorepo aliases)
    fs: {
      allow: [rootDir, ...(hasLocalLiveMonorepo ? [liveMonorepoRoot] : [])],
    },

    hmr: {
      protocol: 'ws',
      host: clientConfig.vite.host,
      port: clientConfig.vite.port,
      clientPort: clientConfig.vite.port,
    },

    proxy: {
      '/api/': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        // WebSocket goes directly to port 3000 (configured in App.tsx)
        // to avoid Vite proxy overhead and HMR contention
      },
      '/swagger': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },

  build: {
    target: clientConfig.build.target,
    outDir: resolve(rootDir, clientConfig.build.outDir ?? 'dist/client'),
    sourcemap: clientConfig.build.sourceMaps,
    minify: clientConfig.build.minify,
    assetsDir: clientConfig.build.assetsDir,
    cssCodeSplit: clientConfig.build.cssCodeSplit,
    chunkSizeWarningLimit: clientConfig.build.chunkSizeWarningLimit,
    emptyOutDir: clientConfig.build.emptyOutDir,
  },
})
