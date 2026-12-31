/** Textos da documentação em `/swagger`. Rotas novas: ponha o nome do grupo em `detail.tags`. */

export const swaggerIntro = `
**Pedidos que gravam** (POST, PUT, DELETE) precisam do token CSRF: \`GET /api/__csrf\` devolve o token e
grava o cookie; repita o valor no header \`X-CSRF-Token\`. Sem ele a resposta é 400, com
\`{ "success": false, "errors": [{ "field": "csrf", ... }] }\`. No app isso é automático, e nesta página
também. Pedidos com \`Authorization: Bearer\` e sem cookies não precisam do token.

**Quem está logado** é dito pelo cookie de sessão ou por \`Authorization: Bearer <token>\`, conforme
\`AUTH_DEFAULT_GUARD\`.

**Erros** têm \`success: false\` e \`error\`. Dados que não passam na validação respondem 422, com o campo
em \`property\` e o motivo em \`summary\`.
`.trim()

export const swaggerTags = [
  { name: 'Health', description: 'O servidor está no ar?' },
  { name: 'Auth', description: 'Criar conta, entrar, sair e saber quem está logado' },
  { name: 'Users', description: 'Exemplo de CRUD, com os dados em memória: somem quando o servidor reinicia' },
  {
    name: 'Rooms',
    description:
      'Falar com as salas dos Live Components a partir de outro sistema (webhook, bot). Em produção exige `Authorization: Bearer <LIVE_API_TOKEN>`',
  },
  { name: 'Live', description: 'Usadas pelo cliente dos Live Components; não é preciso chamá-las à mão' },
  {
    name: 'Monitoring',
    description: 'Métricas e tarefas em segundo plano. Em produção exige `Authorization: Bearer <MONITORING_TOKEN>`',
  },
  { name: 'Security', description: 'Token CSRF' },
  { name: 'Plugins', description: 'Código que os plugins mandam para o navegador' },
]

export const swaggerSecuritySchemes = {
  sessao: {
    type: 'apiKey' as const,
    in: 'cookie' as const,
    name: 'fluxstack_session',
    description: 'Gravado por `POST /api/auth/login`',
  },
  bearer: {
    type: 'http' as const,
    scheme: 'bearer',
    description: 'Token devolvido no login, `LIVE_API_TOKEN` ou `MONITORING_TOKEN`',
  },
}
