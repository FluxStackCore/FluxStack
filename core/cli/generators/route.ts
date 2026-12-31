import type { Generator } from './index'
import type { GeneratorContext, GeneratorOptions, Template } from './types'
import { templateEngine } from './template-engine'
import { buildLogger } from '@core/utils/build-logger'

const ROUTE_FILE = 'app/server/routes/{{kebabName}}.routes.ts'

const afterGenerate = async (context: GeneratorContext, options: GeneratorOptions) => {
  const { kebabName, camelName, pascalName } = templateEngine.names(options.name)
  context.logger.info('Next steps:')
  context.logger.info('1. Register it in app/server/routes/index.ts:')
  context.logger.info(`     import { ${camelName}Routes } from './${kebabName}.routes'`)
  context.logger.info(`     .use(${camelName}Routes)   // answers at /api/${kebabName}s`)
  context.logger.info(`2. Describe the group '${pascalName}s' in config/system/swagger.config.ts`)
}

export class RouteGenerator implements Generator {
  name = 'route'
  description = 'Generate API routes'
  templates = ['crud', 'minimal'] as const

  async generate(context: GeneratorContext, options: GeneratorOptions): Promise<void> {
    const template = this.getTemplate(options.template)

    if (template.hooks?.beforeGenerate) {
      await template.hooks.beforeGenerate(context, options)
    }

    const files = await templateEngine.processTemplate(template, context, options)

    if (options.dryRun) {
      buildLogger.info(`\n📋 Would generate route '${options.name}':\n`)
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

    buildLogger.success(`Generated route '${options.name}' with ${files.length} files`)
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
      description: 'Full CRUD API routes with validation',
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

const Params = t.Object({ id: t.String({ description: '{{pascalName}} id' }) })
const name = t.String({ minLength: 1, maxLength: 100, description: '{{pascalName}} name' })
const description = t.String({ maxLength: 500, description: '{{pascalName}} description' })

const notFound = { success: false as const, error: '{{pascalName}} not found' }

// TODO: replace with your database. In memory, the data is lost on restart.
const items = new Map<string, typeof {{pascalName}}Schema.static>()

export const {{camelName}}Routes = new Elysia({ prefix: '/{{kebabName}}s', tags: ['{{pascalName}}s'] })
  .get('/', () => ({ success: true as const, items: [...items.values()] }), {
    detail: { summary: 'List {{camelName}}s', description: 'All {{camelName}}s.' },
    response: t.Object({ success: t.Literal(true), items: t.Array({{pascalName}}Schema) }),
  })

  .get(
    '/:id',
    ({ params, status }) => {
      const item = items.get(params.id)
      return item ? { success: true as const, item } : status(404, notFound)
    },
    {
      detail: { summary: 'Get {{camelName}}', description: 'One {{camelName}} by id.' },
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
      detail: { summary: 'Create {{camelName}}', description: 'Creates a {{camelName}}.' },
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
      detail: { summary: 'Update {{camelName}}', description: 'Changes only the fields sent.' },
      params: Params,
      body: t.Object({ name: t.Optional(name), description: t.Optional(description) }, { minProperties: 1 }),
      response: { 200: t.Object({ success: t.Literal(true), item: {{pascalName}}Schema }), 404: ErrorSchema },
    },
  )

  .delete(
    '/:id',
    ({ params, status }) => (items.delete(params.id) ? { success: true as const } : status(404, notFound)),
    {
      detail: { summary: 'Delete {{camelName}}', description: 'Removes the {{camelName}}.' },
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
      description: 'One GET route to start from',
      files: [
        {
          path: ROUTE_FILE,
          content: `import { Elysia, t } from 'elysia'

export const {{camelName}}Routes = new Elysia({ prefix: '/{{kebabName}}s', tags: ['{{pascalName}}s'] }).get(
  '/',
  () => ({ success: true as const, items: [] as string[] }),
  {
    detail: { summary: 'List {{camelName}}s', description: 'All {{camelName}}s.' },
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
