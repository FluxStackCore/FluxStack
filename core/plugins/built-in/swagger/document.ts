/** Completa o documento que o `@elysiajs/swagger` gera a partir das rotas, e a página que o mostra. */

import { installCsrfFetch } from '@core/client/csrf-fetch'

interface MediaType {
  schema?: { type?: string }
}
interface Response {
  description?: string
  content?: Record<string, MediaType>
}
interface Operation {
  requestBody?: unknown
  responses?: Record<string, Response>
}
export interface OpenApiDocument {
  info: { description?: string }
  paths: Record<string, Record<string, Operation>>
}

const STATUS: Record<string, string> = {
  200: 'Sucesso',
  201: 'Criado',
  204: 'Sucesso, sem corpo',
  400: 'Pedido inválido',
  401: 'Não autenticado',
  403: 'Sem permissão',
  404: 'Não encontrado',
  409: 'Conflito com o estado atual',
  422: 'Dados inválidos',
  429: 'Tentativas demais; espere o tempo do header `Retry-After`',
  500: 'Erro interno',
}

const VALIDATION_ERROR: Response = {
  description: 'Dados inválidos: `property` diz qual campo e `summary` o motivo',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['validation'] },
          on: { type: 'string', description: 'Onde está o erro: body, params, query...' },
          property: { type: 'string', example: '/email' },
          summary: { type: 'string', example: 'email: precisa ser um e-mail válido' },
        },
      } as MediaType['schema'] & object,
    },
  },
}

/** Só o formato que a rota de fato devolve: o plugin lista três para qualquer resposta. */
function realContent(content: Record<string, MediaType>): Record<string, MediaType> {
  const json = content['application/json']
  if (!json) return content
  return json.schema?.type === 'string' ? { 'text/plain': json } : { 'application/json': json }
}

/** `intro`: texto em Markdown depois da descrição. Na página, o plugin o poria cru dentro de um atributo HTML. */
export function completeDocument<T extends OpenApiDocument>(document: T, intro?: string): T {
  const paths = Object.fromEntries(
    Object.entries(document.paths).map(([path, operations]) => [
      path,
      Object.fromEntries(
        Object.entries(operations).map(([method, operation]) => {
          const responses: Record<string, Response> = Object.fromEntries(
            Object.entries(operation.responses ?? { 200: {} }).map(([status, response]) => [
              status,
              {
                ...response,
                description: response.description || STATUS[status] || `Resposta ${status}`,
                ...(response.content && { content: realContent(response.content) }),
              },
            ]),
          )
          if (operation.requestBody) responses['422'] ??= VALIDATION_ERROR
          return [method, { ...operation, responses }]
        }),
      ),
    ]),
  )
  const description = [document.info.description, intro].filter(Boolean).join('\n\n')
  return { ...document, info: { ...document.info, description }, paths }
}

/** Um código num `<script>`, sem que um texto dentro dele o feche antes da hora. */
const inlineScript = (code: string) =>
  `<script>${code.replace(/<\/(?=script)/gi, '<\\/').replaceAll('<!--', '<\\!--')}</script>`

/**
 * O que o app põe no navegador, na página da documentação, que não passa pelo Vite: sem o token CSRF, o botão de
 * testar uma rota que grava responderia sempre 400. Os códigos dos plugins (`onEdenInit`) vêm depois.
 */
export const clientScripts = (cookieName: string, pluginCodes: string[]): string =>
  [`(${installCsrfFetch})(${JSON.stringify(cookieName)})`, ...pluginCodes.map((code) => `(function(){${code}\n})()`)]
    .map(inlineScript)
    .join('')
