/**
 * FluxStack internal Vite plugins.
 *
 * Returns all framework-level Vite plugins that should be registered
 * automatically. Consumers just call `fluxstackVitePlugins()` in their
 * vite.config.ts — no need to know about individual internal plugins.
 */

import type { PluginOption } from 'vite'
import { resolve } from 'path'
import tsconfigPaths from 'vite-tsconfig-paths'
import { liveStripPlugin } from '@fluxstack/live/build'
import { env } from '@fluxstack/config'
const isDevelopment = env.get('NODE_ENV', 'development') === 'development'

export function fluxstackVitePlugins(): PluginOption[] {
  return [
    liveStripPlugin({ verbose: false }),
    tsconfigPaths({
      projects: [resolve(import.meta.dirname, '..', '..', 'tsconfig.json')]
    }),
    // Only run type checker in development (saves ~5+ minutes in Docker builds).
    // Import dinâmico: o servidor empacota este arquivo, e o checker importa
    // linters opcionais (stylelint, biome...) que não estão instalados.
    isDevelopment && import('vite-plugin-checker').then(({ default: checker }) => checker({
      typescript: true,
      overlay: true
    })),
  ]
}
