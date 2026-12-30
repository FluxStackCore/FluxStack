/** Cache em memória: páginas, `cached()` e o que o app guardar com `@server/cache`. */
import { defineConfig, integerBetween } from '../../core/config/define'

export const cacheConfig = defineConfig({
  /** Quanto um driver em memória guarda, em bytes estimados (padrão: 32 MB; o processo cresce umas 3 vezes isso). 0 = sem teto. */
  maxBytes: integerBetween('CACHE_MAX_BYTES', 33_554_432, 0),
})

export type CacheConfig = typeof cacheConfig

export default cacheConfig
