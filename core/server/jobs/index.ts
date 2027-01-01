/** Tarefas em segundo plano. Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/background-jobs.md */
import { jobsConfig } from '../../config/system/jobs.config'
import { processSingleton } from '../../utils/process-singleton'
import { JobRunner, type Job, type JobOptions } from './runner'

export { MAX_FAILED, MemoryJobStore, type ClaimedJob, type FailedJob, type JobClaim, type JobStore } from './store'
export type { EnqueueOptions, Job, JobContext, JobOptions } from './runner'

/** A fila deste processo, a mesma para rotas, páginas, Server Actions e Live Components. */
export const jobs = processSingleton('jobs', () => new JobRunner(jobsConfig))

/** Nomes definidos nesta cópia do código; a das páginas tem os seus. */
const names = new Set<string>()

/**
 * Uma tarefa que não pode se perder: tenta de novo se falhar e volta depois de uma queda.
 *
 *   export const boasVindas = defineJob({
 *     name: 'boas-vindas',
 *     run: async ({ userId }: { userId: number }) => { ... },
 *   })
 *   await boasVindas.enqueue({ userId: 7 })
 */
export function defineJob<Payload = undefined>(options: JobOptions<Payload>): Job<Payload> {
  // Em desenvolvimento o Vite recarrega o arquivo da tarefa quando ele muda.
  const reloading = (import.meta as { hot?: unknown }).hot !== undefined
  if (names.has(options.name) && !reloading) throw new Error(`Há duas tarefas com o nome "${options.name}"`)
  names.add(options.name)
  return jobs.define(options)
}
