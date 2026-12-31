import type { Generator } from './index'
import type { GeneratorContext, GeneratorOptions, Template } from './types'
import { templateEngine } from './template-engine'
import { buildLogger } from '@core/utils/build-logger'

export class ServiceGenerator implements Generator {
  name = 'service'
  description = 'Gera um service com as regras de negócio'
  templates = ['crud', 'repository', 'minimal'] as const

  async generate(context: GeneratorContext, options: GeneratorOptions): Promise<void> {
    const template = this.getTemplate(options.template)

    if (template.hooks?.beforeGenerate) {
      await template.hooks.beforeGenerate(context, options)
    }

    const files = await templateEngine.processTemplate(template, context, options)

    if (options.dryRun) {
      buildLogger.info(`\n📋 O service '${options.name}' teria estes arquivos:\n`)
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

    buildLogger.success(`Service '${options.name}' gerado, com ${files.length} arquivos`)
  }

  private getTemplate(templateName?: string): Template {
    switch (templateName) {
      case 'minimal':
        return this.getMinimalTemplate()
      case 'repository':
        return this.getRepositoryTemplate()
      default:
        return this.getCrudTemplate()
    }
  }

  private getCrudTemplate(): Template {
    return {
      name: 'crud-service',
      description: 'Service com CRUD completo, validação e tratamento de erros',
      files: [...crudServiceFiles],
      hooks: {
        afterGenerate: async (context, _options, files) => {
          context.logger.info(`Arquivos do service:`)
          files.forEach((file) => {
            context.logger.info(`  - ${file}`)
          })
          context.logger.info(`\nPróximos passos:`)
          context.logger.info(`1. Troque o repositório em memória pelo seu banco de dados`)
          context.logger.info(`2. Acrescente as suas regras de negócio`)
          context.logger.info(`3. Ajuste o tratamento de erros e o log`)
        },
      },
    }
  }

  private getMinimalTemplate(): Template {
    return {
      name: 'minimal-service',
      description: 'Service mínimo, só com a estrutura',
      files: [
        {
          path: 'app/server/services/{{kebabName}}.service.ts',
          content: `export class {{pascalName}}Service {
  async findAll() {
    // TODO: Implement find all logic
    return []
  }

  async findById(id: string) {
    // TODO: Implement find by id logic
    return null
  }

  async create(data: Record<string, unknown>) {
    // TODO: Implement create logic
    return data
  }

  async update(id: string, data: Record<string, unknown>) {
    // TODO: Implement update logic
    return { id, ...data }
  }

  async delete(id: string) {
    // TODO: Implement delete logic
    return true
  }
}
`,
        },
      ],
    }
  }

  private getRepositoryTemplate(): Template {
    return {
      name: 'repository-service',
      description: 'Service com repositório',
      files: [
        {
          path: 'app/server/services/{{kebabName}}.service.ts',
          content: `import { {{pascalName}}Repository } from '../repositories/{{kebabName}}.repository'

export class {{pascalName}}Service {
  private repository: {{pascalName}}Repository

  constructor() {
    this.repository = new {{pascalName}}Repository()
  }

  async findAll() {
    return await this.repository.findAll()
  }

  async findById(id: string) {
    return await this.repository.findById(id)
  }

  async create(data: Record<string, unknown>) {
    // Add business logic here
    return await this.repository.create(data)
  }

  async update(id: string, data: Record<string, unknown>) {
    // Add business logic here
    return await this.repository.update(id, data)
  }

  async delete(id: string) {
    return await this.repository.delete(id)
  }
}
`,
        },
        {
          path: 'app/server/repositories/{{kebabName}}.repository.ts',
          content: `export class {{pascalName}}Repository {
  async findAll() {
    // TODO: Implement database query
    return []
  }

  async findById(id: string) {
    // TODO: Implement database query
    return null
  }

  async create(data: Record<string, unknown>) {
    // TODO: Implement database insert
    return data
  }

  async update(id: string, data: Record<string, unknown>) {
    // TODO: Implement database update
    return { id, ...data }
  }

  async delete(id: string) {
    // TODO: Implement database delete
    return true
  }
}
`,
        },
      ],
    }
  }
}

/** O service com o que ele importa: o controller CRUD usa os mesmos, e cada gerador compila sozinho. */
export const crudServiceFiles: Template['files'] = [
  {
    path: 'app/server/services/{{kebabName}}.service.ts',
    content: `import type { {{pascalName}}, Create{{pascalName}}, Update{{pascalName}} } from '../schemas/{{kebabName}}.schema'
import { {{pascalName}}Repository } from '../repositories/{{kebabName}}.repository'
import { ValidationError, NotFoundError } from '@core/utils/errors'
import { logger } from '@core/utils/logger'

export class {{pascalName}}Service {
  private repository: {{pascalName}}Repository

  constructor() {
    this.repository = new {{pascalName}}Repository()
  }

  async findAll(): Promise<{{pascalName}}[]> {
    try {
      logger.debug('Listando {{camelName}}s')
      const {{camelName}}s = await this.repository.findAll()
      logger.info(\`\${{{camelName}}s.length} {{camelName}}s encontrados\`)
      return {{camelName}}s
    } catch (error) {
      logger.error('Não foi possível listar {{camelName}}s', { error })
      throw new Error('Não foi possível listar {{camelName}}s')
    }
  }

  async findById(id: string): Promise<{{pascalName}} | null> {
    try {
      this.validateId(id)
      
      logger.debug(\`Buscando {{camelName}} com o id \${id}\`)
      const {{camelName}} = await this.repository.findById(id)
      
      if (!{{camelName}}) {
        logger.warn(\`{{pascalName}} não existe com o id \${id}\`)
        return null
      }
      
      logger.info(\`{{camelName}} encontrado: \${{{camelName}}.name}\`)
      return {{camelName}}
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error
      }
      logger.error(\`Não foi possível buscar {{camelName}} com o id \${id}\`, { error })
      throw new Error('Não foi possível buscar {{camelName}}')
    }
  }

  async create(data: Create{{pascalName}}): Promise<{{pascalName}}> {
    try {
      this.validateCreateData(data)
      
      logger.debug('Criando {{camelName}}', { data })
      
      // Check for duplicates
      const existing = await this.repository.findByName(data.name)
      if (existing) {
        throw new ValidationError('Já existe {{pascalName}} com este nome')
      }
      
      const {{camelName}} = await this.repository.create({
        ...data,
        id: this.generateId(),
        createdAt: new Date(),
        updatedAt: new Date()
      })
      
      logger.info(\`{{camelName}} criado: \${{{camelName}}.name}\`, { id: {{camelName}}.id })
      return {{camelName}}
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error
      }
      logger.error('Não foi possível criar {{camelName}}', { error, data })
      throw new Error('Não foi possível criar {{camelName}}')
    }
  }

  async update(id: string, data: Update{{pascalName}}): Promise<{{pascalName}} | null> {
    try {
      this.validateId(id)
      this.validateUpdateData(data)
      
      logger.debug(\`Alterando {{camelName}} com o id \${id}\`, { data })
      
      const existing = await this.repository.findById(id)
      if (!existing) {
        logger.warn(\`{{pascalName}} a alterar não existe com o id \${id}\`)
        return null
      }
      
      // Check for name conflicts if name is being updated
      if (data.name && data.name !== existing.name) {
        const nameConflict = await this.repository.findByName(data.name)
        if (nameConflict && nameConflict.id !== id) {
          throw new ValidationError('Já existe {{pascalName}} com este nome')
        }
      }
      
      const updated{{pascalName}} = await this.repository.update(id, {
        ...data,
        updatedAt: new Date()
      })
      
      logger.info(\`{{camelName}} alterado: \${updated{{pascalName}}?.name}\`, { id })
      return updated{{pascalName}}
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error
      }
      logger.error(\`Não foi possível alterar {{camelName}} com o id \${id}\`, { error, data })
      throw new Error('Não foi possível alterar {{camelName}}')
    }
  }

  async delete(id: string): Promise<boolean> {
    try {
      this.validateId(id)
      
      logger.debug(\`Removendo {{camelName}} com o id \${id}\`)
      
      const existing = await this.repository.findById(id)
      if (!existing) {
        logger.warn(\`{{pascalName}} a remover não existe com o id \${id}\`)
        return false
      }
      
      const deleted = await this.repository.delete(id)
      
      if (deleted) {
        logger.info(\`{{camelName}} removido: \${existing.name}\`, { id })
      }
      
      return deleted
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error
      }
      logger.error(\`Não foi possível remover {{camelName}} com o id \${id}\`, { error })
      throw new Error('Não foi possível remover {{camelName}}')
    }
  }

  async search(query: string): Promise<{{pascalName}}[]> {
    try {
      if (!query || query.trim().length === 0) {
        throw new ValidationError('Informe o que buscar')
      }
      
      logger.debug(\`Buscando {{camelName}}s por \${query}\`)
      const results = await this.repository.search(query.trim())
      logger.info(\`\${results.length} {{camelName}}s encontrados para \${query}\`)
      
      return results
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error
      }
      logger.error(\`Não foi possível buscar {{camelName}}s por \${query}\`, { error })
      throw new Error('Não foi possível buscar {{camelName}}s')
    }
  }

  private validateId(id: string): void {
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
      throw new ValidationError('Id inválido')
    }
  }

  private validateCreateData(data: Create{{pascalName}}): void {
    if (!data) {
      throw new ValidationError('Faltam os dados de {{pascalName}}')
    }
    
    if (!data.name || typeof data.name !== 'string' || data.name.trim().length === 0) {
      throw new ValidationError('Informe o nome de {{pascalName}}')
    }
    
    if (data.name.length > 100) {
      throw new ValidationError('O nome de {{pascalName}} tem no máximo 100 caracteres')
    }
    
    if (data.description && data.description.length > 500) {
      throw new ValidationError('A descrição de {{pascalName}} tem no máximo 500 caracteres')
    }
  }

  private validateUpdateData(data: Update{{pascalName}}): void {
    if (!data || Object.keys(data).length === 0) {
      throw new ValidationError('Faltam os dados a alterar')
    }
    
    if (data.name !== undefined) {
      if (!data.name || typeof data.name !== 'string' || data.name.trim().length === 0) {
        throw new ValidationError('O nome de {{pascalName}} não pode ser vazio')
      }
      
      if (data.name.length > 100) {
        throw new ValidationError('O nome de {{pascalName}} tem no máximo 100 caracteres')
      }
    }
    
    if (data.description !== undefined && data.description && data.description.length > 500) {
      throw new ValidationError('A descrição de {{pascalName}} tem no máximo 500 caracteres')
    }
  }

  private generateId(): string {
    return \`{{kebabName}}_\${Date.now()}_\${Math.random().toString(36).substr(2, 9)}\`
  }
}
`,
  },
  {
    path: 'app/server/repositories/{{kebabName}}.repository.ts',
    content: `import type { {{pascalName}} } from '../schemas/{{kebabName}}.schema'

// In-memory storage for demo purposes
// Replace with your preferred database implementation
let {{camelName}}Store: {{pascalName}}[] = []

export class {{pascalName}}Repository {
  async findAll(): Promise<{{pascalName}}[]> {
    return [...{{camelName}}Store]
  }

  async findById(id: string): Promise<{{pascalName}} | null> {
    const {{camelName}} = {{camelName}}Store.find(item => item.id === id)
    return {{camelName}} || null
  }

  async findByName(name: string): Promise<{{pascalName}} | null> {
    const {{camelName}} = {{camelName}}Store.find(item => 
      item.name.toLowerCase() === name.toLowerCase()
    )
    return {{camelName}} || null
  }

  async create(data: {{pascalName}}): Promise<{{pascalName}}> {
    {{camelName}}Store.push(data)
    return data
  }

  async update(id: string, data: Partial<{{pascalName}}>): Promise<{{pascalName}} | null> {
    const current = {{camelName}}Store.find(item => item.id === id)
    if (!current) return null

    return Object.assign(current, data)
  }

  async delete(id: string): Promise<boolean> {
    const index = {{camelName}}Store.findIndex(item => item.id === id)
    
    if (index === -1) {
      return false
    }
    
    {{camelName}}Store.splice(index, 1)
    return true
  }

  async search(query: string): Promise<{{pascalName}}[]> {
    const lowerQuery = query.toLowerCase()
    return {{camelName}}Store.filter(item =>
      item.name.toLowerCase().includes(lowerQuery) ||
      (item.description && item.description.toLowerCase().includes(lowerQuery))
    )
  }

  async count(): Promise<number> {
    return {{camelName}}Store.length
  }

  async clear(): Promise<void> {
    {{camelName}}Store = []
  }
}
`,
  },
  {
    path: 'app/server/schemas/{{kebabName}}.schema.ts',
    content: `import { t } from 'elysia'

export const {{pascalName}}Schema = t.Object({
  id: t.String(),
  name: t.String(),
  description: t.Optional(t.String()),
  createdAt: t.Date(),
  updatedAt: t.Date()
})

export const Create{{pascalName}}Schema = t.Object({
  name: t.String({
    minLength: 1,
    maxLength: 100,
    error: 'O nome tem de 1 a 100 caracteres'
  }),
  description: t.Optional(t.String({
    maxLength: 500,
    error: 'A descrição tem no máximo 500 caracteres'
  }))
})

export const Update{{pascalName}}Schema = t.Partial(Create{{pascalName}}Schema)

export type {{pascalName}} = typeof {{pascalName}}Schema.static
export type Create{{pascalName}} = typeof Create{{pascalName}}Schema.static
export type Update{{pascalName}} = typeof Update{{pascalName}}Schema.static
`,
  },
]
