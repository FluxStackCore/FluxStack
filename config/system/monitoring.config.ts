/** Acompanhamento em produção: `/api/metrics`, tarefas que falharam e aviso de lentidão. */
import { config, defineConfig, integerBetween } from '../../core/config/define'

export const monitoringConfig = defineConfig({
  // `Authorization: Bearer <token>` de /api/metrics e /api/jobs. Sem ele, abertas em desenvolvimento e fechadas em produção
  token: config.string('MONITORING_TOKEN', ''),
  // Rota, página ou action que passar disso vai para o log. 0 desliga
  slowRequestMs: integerBetween('SLOW_REQUEST_MS', process.env.NODE_ENV === 'production' ? 1000 : 0, 0),
})

export type MonitoringConfig = typeof monitoringConfig
export default monitoringConfig
