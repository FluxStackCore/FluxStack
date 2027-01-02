/**
 * Server Actions: o que usar dentro de uma função `'use server'`.
 * Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/server-actions.md
 */
export { actionRequest } from '@core/plugins/built-in/rsc/action-context'
export type { ActionCookieOptions, ActionRequest } from '@core/plugins/built-in/rsc/action-context'
export { parseInput, type ParsedInput } from '@core/plugins/built-in/rsc/action-input'
export { t } from 'elysia'
export { privateUpload, savePrivateUpload, saveUpload, type SaveUploadOptions } from '@core/server/uploads'
