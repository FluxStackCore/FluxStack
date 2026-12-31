/**
 * Tarefas em segundo plano. Uma por arquivo, exportada aqui: é assim que o servidor as conhece ao ligar e
 * retoma as que ficaram na fila.
 *
 *   // app/server/jobs/welcome.ts
 *   export const welcome = defineJob({
 *     name: 'welcome',
 *     run: async ({ userId }: { userId: number }) => sendWelcomeEmail(userId),
 *   })
 *
 *   // aqui
 *   export { welcome } from './welcome'
 *
 *   // numa rota, Server Action ou Live Component
 *   await welcome.enqueue({ userId: 7 })
 */
export {}
