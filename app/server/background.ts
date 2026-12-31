/**
 * Trabalho que a pessoa não precisa esperar.
 * - `after`: roda depois da resposta. Uma queda do servidor perde.
 * - `defineJob`: fica na fila, tenta de novo se falhar, pode ser agendada e se repetir. Ver ./jobs/index.ts.
 *
 * Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/background-jobs.md
 */
export { after } from '@core/server/after'
export { defineJob, type Job, type JobContext, type JobOptions } from '@core/server/jobs'
