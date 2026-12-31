import { defineConfig } from 'vitest/config'
import { existsSync } from 'fs'
import { resolve } from 'path'

// Os `*.test.ts` ficam fora do tsconfig.json, então os `paths` não valem para eles:
// sem estes aliases, um teste que importa `@fluxstack/live` recebe a versão do npm
// enquanto o código testado usa o source. Fora deste workspace, vale a do npm.
const live = (name: string, dir: string, entry = 'index.ts') => ({
  find: new RegExp(`^@fluxstack/${name}$`),
  replacement: resolve(import.meta.dirname, `../fluxstack-live/packages/${dir}/src/${entry}`),
})
const liveSource = [
  live('live', 'core'),
  live('live/build', 'core', 'build/index.ts'),
  live('live-client', 'client'),
  live('live-client/testing', 'client', 'testing/index.ts'),
  live('live-react', 'react'),
  live('live-elysia', 'elysia'),
  live('plugin-kit', 'plugin-kit'),
].filter(({ replacement }) => existsSync(replacement))

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    // Os pacotes live vêm do source (tsconfig paths) e têm o próprio node_modules:
    // sem isto, testes de tela carregam duas cópias do React.
    dedupe: ['react', 'react-dom'],
    alias: [
      ...liveSource,
      { find: '@/', replacement: resolve(import.meta.dirname, './') + '/' },
      { find: '@server/', replacement: resolve(import.meta.dirname, './app/server/') + '/' },
      { find: '@client/', replacement: resolve(import.meta.dirname, './app/client/') + '/' },
      { find: '@core/', replacement: resolve(import.meta.dirname, './core/') + '/' },
      { find: '@config/', replacement: resolve(import.meta.dirname, './config/') + '/' },
      { find: '@app/', replacement: resolve(import.meta.dirname, './app/') + '/' },
      { find: '@shared/', replacement: resolve(import.meta.dirname, './app/shared/') + '/' },
    ],
  },

  test: {
    globals: true,
    // Falha se algum teste gravar em core/.
    globalSetup: ['tests/core-untouched.ts'],
    // Muitos testes criam processos e pastas: com a máquina ocupada, os 5 e 10 s do padrão não bastam.
    testTimeout: 20_000,
    hookTimeout: 60_000,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    server: { deps: { inline: [/zustand/] } },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'tests/', '*.config.ts', 'dist/', 'ai-context/', 'examples/'],
      thresholds: {
        branches: 0,
        functions: 0,
        lines: 0,
        statements: 0,
      },
    },
  },
})
