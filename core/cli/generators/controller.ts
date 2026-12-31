import type { Generator } from './index'
import type { GeneratorContext, GeneratorOptions, Template } from './types'
import { templateEngine } from './template-engine'
import { crudServiceFiles } from './service'
import { buildLogger } from '@core/utils/build-logger'

export class ControllerGenerator implements Generator {
  name = 'controller'
  description = 'Gera um controller com as operações de CRUD'
  templates = ['crud', 'minimal'] as const

  async generate(context: GeneratorContext, options: GeneratorOptions): Promise<void> {
    const template = this.getTemplate(options.template)

    // Execute before hook if present
    if (template.hooks?.beforeGenerate) {
      await template.hooks.beforeGenerate(context, options)
    }

    const files = await templateEngine.processTemplate(template, context, options)

    if (options.dryRun) {
      buildLogger.info(`\n📋 O controller '${options.name}' teria estes arquivos:\n`)
      for (const file of files) {
        buildLogger.info(`${file.action === 'create' ? '📄' : '✏️'} ${file.path}`)
      }
      return
    }

    await templateEngine.generateFiles(files, options.dryRun)

    // Execute after hook if present
    if (template.hooks?.afterGenerate) {
      const filePaths = files.map((f) => f.path)
      await template.hooks.afterGenerate(context, options, filePaths)
    }

    buildLogger.success(`Controller '${options.name}' gerado, com ${files.length} arquivos`)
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
      name: 'crud-controller',
      description: 'Controller com CRUD completo e validação',
      files: [
        {
          path: 'app/server/controllers/{{kebabName}}.controller.ts',
          content: `import { Elysia, t } from 'elysia'
import { {{pascalName}}Service } from '../services/{{kebabName}}.service'
import {
  Create{{pascalName}}Schema,
  Update{{pascalName}}Schema,
  type Create{{pascalName}},
  type Update{{pascalName}},
} from '../schemas/{{kebabName}}.schema'
import { NotFoundError, ValidationError } from '@core/utils/errors'

export class {{pascalName}}Controller {
  private service: {{pascalName}}Service

  constructor() {
    this.service = new {{pascalName}}Service()
  }

  routes() {
    return new Elysia({ prefix: '/{{kebabName}}s' })
      .get('/', this.getAll.bind(this))
      .get('/:id', this.getById.bind(this), {
        params: t.Object({
          id: t.String()
        })
      })
      .post('/', this.create.bind(this), {
        body: Create{{pascalName}}Schema
      })
      .put('/:id', this.update.bind(this), {
        params: t.Object({
          id: t.String()
        }),
        body: Update{{pascalName}}Schema
      })
      .delete('/:id', this.delete.bind(this), {
        params: t.Object({
          id: t.String()
        })
      })
  }

  async getAll() {
    try {
      const {{camelName}}s = await this.service.findAll()
      return {
        success: true,
        data: {{camelName}}s,
        count: {{camelName}}s.length
      }
    } catch (error) {
      throw new Error(\`Não foi possível listar {{camelName}}s: \${error instanceof Error ? error.message : 'erro desconhecido'}\`)
    }
  }

  async getById({ params }: { params: { id: string } }) {
    try {
      const {{camelName}} = await this.service.findById(params.id)
      
      if (!{{camelName}}) {
        throw new NotFoundError('{{pascalName}} não existe')
      }

      return {
        success: true,
        data: {{camelName}}
      }
    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error
      }
      throw new Error(\`Não foi possível buscar {{camelName}}: \${error instanceof Error ? error.message : 'erro desconhecido'}\`)
    }
  }

  async create({ body }: { body: Create{{pascalName}} }) {
    try {
      const {{camelName}} = await this.service.create(body)

      return {
        success: true,
        data: {{camelName}},
        message: '{{pascalName}}: registro criado'
      }
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error
      }
      throw new Error(\`Não foi possível criar {{camelName}}: \${error instanceof Error ? error.message : 'erro desconhecido'}\`)
    }
  }

  async update({ params, body }: { params: { id: string }, body: Update{{pascalName}} }) {
    try {
      const {{camelName}} = await this.service.update(params.id, body)
      
      if (!{{camelName}}) {
        throw new NotFoundError('{{pascalName}} não existe')
      }

      return {
        success: true,
        data: {{camelName}},
        message: '{{pascalName}}: registro alterado'
      }
    } catch (error) {
      if (error instanceof NotFoundError || error instanceof ValidationError) {
        throw error
      }
      throw new Error(\`Não foi possível alterar {{camelName}}: \${error instanceof Error ? error.message : 'erro desconhecido'}\`)
    }
  }

  async delete({ params }: { params: { id: string } }) {
    try {
      const deleted = await this.service.delete(params.id)
      
      if (!deleted) {
        throw new NotFoundError('{{pascalName}} não existe')
      }

      return {
        success: true,
        message: '{{pascalName}}: registro removido'
      }
    } catch (error) {
      if (error instanceof NotFoundError) {
        throw error
      }
      throw new Error(\`Não foi possível remover {{camelName}}: \${error instanceof Error ? error.message : 'erro desconhecido'}\`)
    }
  }
}
`,
        },
        ...crudServiceFiles,
      ],
      hooks: {
        afterGenerate: async (context, options, files) => {
          context.logger.info(`Arquivos do controller:`)
          files.forEach((file) => {
            context.logger.info(`  - ${file}`)
          })
          context.logger.info(`\nPróximos passos:`)
          const { kebabName, pascalName } = templateEngine.names(options.name)
          context.logger.info(`1. Registre em app/server/routes/index.ts:`)
          context.logger.info(
            `     import { ${pascalName}Controller } from '@server/controllers/${kebabName}.controller'`,
          )
          context.logger.info(`     .use(new ${pascalName}Controller().routes())   // responde em /api/${kebabName}s`)
          context.logger.info(`2. Troque o repositório em memória pelo seu banco de dados`)
        },
      },
    }
  }

  private getMinimalTemplate(): Template {
    return {
      name: 'minimal-controller',
      description: 'Controller mínimo, só com a estrutura',
      files: [
        {
          path: 'app/server/controllers/{{kebabName}}.controller.ts',
          content: `import { Elysia } from 'elysia'

export class {{pascalName}}Controller {
  routes() {
    return new Elysia({ prefix: '/{{kebabName}}s' })
      .get('/', this.index.bind(this))
      .get('/:id', this.show.bind(this))
      .post('/', this.create.bind(this))
      .put('/:id', this.update.bind(this))
      .delete('/:id', this.destroy.bind(this))
  }

  async index() {
    // TODO: listar
    return {
      success: true,
      data: [],
      message: 'Lista de {{camelName}}s'
    }
  }

  async show({ params }: { params: { id: string } }) {
    // TODO: buscar um
    return {
      success: true,
      data: { id: params.id },
      message: 'Um {{camelName}}'
    }
  }

  async create({ body }: { body: unknown }) {
    // TODO: criar
    return {
      success: true,
      data: body,
      message: '{{pascalName}}: registro criado'
    }
  }

  async update({ params, body }: { params: { id: string }, body: unknown }) {
    // TODO: alterar
    return {
      success: true,
      data: { id: params.id, changes: body },
      message: '{{pascalName}}: registro alterado'
    }
  }

  async destroy({ params }: { params: { id: string } }) {
    // TODO: remover
    return {
      success: true,
      message: '{{pascalName}}: registro removido'
    }
  }
}
`,
        },
      ],
    }
  }
}
