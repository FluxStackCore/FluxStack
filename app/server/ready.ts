/**
 * O que precisa estar de pé para o site atender. `GET /api/ready` responde 503 se algo daqui falhar, e a plataforma
 * não põe no ar uma versão que não funciona. Registre em app/server/index.ts:
 *
 *   ready.check('banco', () => db().query('SELECT 1').get())
 *   ready.check('estoque', () => estoque.ping(), { timeout: 1000 })
 *
 * Só o indispensável: com um servidor só, uma conferência que falha tira o site inteiro do ar. O e-mail fora do ar
 * não impede ninguém de navegar.
 */
export { ready, type ReadyCheckOptions } from '@core/server/ready'
