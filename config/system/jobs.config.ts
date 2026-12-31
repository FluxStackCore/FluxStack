/** Tarefas em segundo plano (core/server/jobs). */
import { defineConfig, integerBetween } from '../../core/config/define'

export const jobsConfig = defineConfig({
  // Quantas rodam ao mesmo tempo neste servidor
  concurrency: integerBetween('JOBS_CONCURRENCY', 5, 1, 1000),
  // Espera antes da segunda tentativa; as seguintes esperam 4 vezes mais que a anterior, até 1 hora
  retrySeconds: integerBetween('JOBS_RETRY_SECONDS', 10, 1, 3600),
})

export type JobsConfig = typeof jobsConfig
export default jobsConfig
