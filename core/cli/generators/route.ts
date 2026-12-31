import type { Generator } from './index'
import type { GeneratorContext, GeneratorOptions, Template } from './types'
import { templateEngine } from './template-engine'
import { buildLogger } from '@core/utils/build-logger'

const ROUTE_FILE = 'app/server/routes/{{kebabName}}.routes.ts'

const afterGenerate = async (context: GeneratorContext, options: GeneratorOptions) => {
  const { kebabName, camelName, pascalName } = templateEngine.names(options.name)
  context.logger.info('Próximos passos:')
  context.logger.info('1. Registre em app/server/routes/index.ts:')
  context.logger.info(`     import { ${camelName}Routes } from './${kebabName}.routes'`)
  context.logger.info(`     .use(${camelName}Routes)   // responde em /api/${kebabName}s`)
  context.logger.info(`2. Descreva o grupo '${pascalName}s' em config/system/swagger.config.ts`)
}

export class RouteGenerator implements Generator {
  name = 'route'
  description = 'Gera rotas de API'
  templates = ['crud', 'minimal'] as const

  async generate(context: GeneratorContext, options: GeneratorOptions): Promise<void> {
    const template = this.getTemplate(options.template)

    if (template.hooks?.beforeGenerate) {
      await template.hooks.beforeGenerate(context, options)
    }

    const files = await templateEngine.processTemplate(template, context, options)

    if (options.dryRun) {
      buildLogger.info(`\n📋 A rota '${options.name}' teria estes arquivos:\n`)
      for (const file of files) {
        buildLogger.info(`${file.action === 'create' ? '📄' : '✏️'} ${file.path}`)
      }
      return
    }

    await templateEngine.generateFiles(files, options.dryRun)

    if (template.hooks?.afterGenerate) {
      const filePaths = files.map((f) => f.path)
      await template.hooks.afterGenerate(context, options, filePaths)
    }

    buildLogger.success(`Rota '${options.name}' gerada, com ${files.length} arquivos`)
  }

  private getTemplate(templateName?: string): Template {
    switch (templateName) {
      case 'minimal':
        return this.getMinimalTemplate()
      default:
        return this.getCrudTemplate()
    }
  }

  private getCrudTemplate(): Template {
    return {
      name: 'crud-route',
      description: 'Rotas de CRUD completo, com validação',
      files: [
        {
          path: ROUTE_FILE,
          content: `import { Elysia, t } from 'elysia'

const {{pascalName}}Schema = t.Object({
  id: t.String(),
  name: t.String(),
  description: t.Optional(t.String()),
})

const ErrorSchema = t.Object({ success: t.Literal(false), error: t.String() })

const Params = t.Object({ id: t.String({ description: 'Id de {{pascalName}}' }) })
const name = t.String({ minLength: 1, maxLength: 100, description: 'Nome de {{pascalName}}' })
const description = t.String({ maxLength: 500, description: 'Descrição de {{pascalName}}' })

const notFound = { success: false as const, error: '{{pascalName}} não existe' }

// TODO: troque pelo seu banco de dados. Em memória, os dados somem ao reiniciar.
const items = new Map<string, typeof {{pascalName}}Schema.static>()

export const {{camelName}}Routes = new Elysia({ prefix: '/{{kebabName}}s', tags: ['{{pascalName}}s'] })
  .get('/', () => ({ success: true as const, items: [...items.values()] }), {
    detail: { summary: 'Listar {{camelName}}s', description: 'Todos os registros.' },
    response: t.Object({ success: t.Literal(true), items: t.Array({{pascalName}}Schema) }),
  })

  .get(
    '/:id',
    ({ params, status }) => {
      const item = items.get(params.id)
      return item ? { success: true as const, item } : status(404, notFound)
    },
    {
      detail: { summary: 'Buscar {{camelName}}', description: 'Um registro, pelo id.' },
      params: Params,
      response: { 200: t.Object({ success: t.Literal(true), item: {{pascalName}}Schema }), 404: ErrorSchema },
    },
  )

  .post(
    '/',
    ({ body, status }) => {
      const item = { id: crypto.randomUUID(), ...body }
      items.set(item.id, item)
      return status(201, { success: true as const, item })
    },
    {
      detail: { summary: 'Criar {{camelName}}', description: 'Cria um registro.' },
      body: t.Object({ name, description: t.Optional(description) }),
      response: { 201: t.Object({ success: t.Literal(true), item: {{pascalName}}Schema }) },
    },
  )

  .put(
    '/:id',
    ({ params, body, status }) => {
      const current = items.get(params.id)
      if (!current) return status(404, notFound)
      const item = { ...current, ...body }
      items.set(item.id, item)
      return { success: true as const, item }
    },
    {
      detail: { summary: 'Alterar {{camelName}}', description: 'Muda só os campos enviados.' },
      params: Params,
      body: t.Object({ name: t.Optional(name), description: t.Optional(description) }, { minProperties: 1 }),
      response: { 200: t.Object({ success: t.Literal(true), item: {{pascalName}}Schema }), 404: ErrorSchema },
    },
  )

  .delete(
    '/:id',
    ({ params, status }) => (items.delete(params.id) ? { success: true as const } : status(404, notFound)),
    {
      detail: { summary: 'Remover {{camelName}}', description: 'Remove o registro.' },
      params: Params,
      response: { 200: t.Object({ success: t.Literal(true) }), 404: ErrorSchema },
    },
  )
`,
        },
      ],
      hooks: { afterGenerate },
    }
  }

  private getMinimalTemplate(): Template {
    return {
      name: 'minimal-route',
      description: 'Uma rota GET para começar',
      files: [
        {
          path: ROUTE_FILE,
          content: `import { Elysia, t } from 'elysia'

export const {{camelName}}Routes = new Elysia({ prefix: '/{{kebabName}}s', tags: ['{{pascalName}}s'] }).get(
  '/',
  () => ({ success: true as const, items: [] as string[] }),
  {
    detail: { summary: 'Listar {{camelName}}s', description: 'Todos os registros.' },
    response: t.Object({ success: t.Literal(true), items: t.Array(t.String()) }),
  },
)
`,
        },
      ],
      hooks: { afterGenerate },
    }
  }
}
