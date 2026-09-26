/**
 * FluxStack Cache System - Contracts
 *
 * O contrato `CacheDriver` mora no CORE (core/types/cache.ts) para que plugins
 * do framework (ex.: cache de página do RSC) não dependam do app. Aqui só
 * reexportamos — os drivers do app (Memory/File/Hybrid) o implementam.
 *
 * Inspirado no Cache do Laravel: driver swappable via config.
 */
export type { CacheDriver } from '@core/types/cache'
