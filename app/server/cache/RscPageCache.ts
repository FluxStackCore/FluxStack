/**
 * RSC/SSR page cache — helpers.
 *
 * Mora no framework (@core/plugins/built-in/rsc/cache) para que o plugin RSC
 * não dependa do app. Este arquivo só reexporta, por compatibilidade.
 */
export {
  normalizeCacheKey,
  computeEtag,
  makeCachedPage,
  parseCacheDirective,
  PAGE_CACHE_PREFIX,
} from '@core/plugins/built-in/rsc/cache'
export type { CachedPage } from '@core/plugins/built-in/rsc/cache'
