import { Elysia, t } from 'elysia'
import { auth } from '@app/server/auth/middleware'
import { UsersController } from '@app/server/controllers/users.controller'

const UserSchema = t.Object({
  id: t.Number(),
  name: t.String(),
  email: t.String(),
  createdAt: t.Date(),
})

const ErrorSchema = (description: string) => t.Object({ success: t.Literal(false), error: t.String() }, { description })

const UserParams = t.Object({
  id: t.String({ description: 'Id do usuário', examples: ['1'] }),
})

const name = t.String({
  minLength: 2,
  pattern: '\\S\\s*\\S',
  description: 'Nome, com pelo menos 2 letras',
  examples: ['Ana Souza'],
})
const email = t.String({
  format: 'email',
  description: 'E-mail, único entre os usuários',
  examples: ['ana@exemplo.com'],
})

const failure = (error: string) => ({ success: false as const, error })
const invalidId = failure('Id inválido')

const loggedOut = ErrorSchema('Precisa entrar')
const security: Array<Record<string, string[]>> = [{ sessao: [] }, { bearer: [] }]

/** CRUD de exemplo: os dados ficam em memória (ver `UsersController`). Só para quem entrou. */
export const usersRoutes = new Elysia({ prefix: '/users', tags: ['Users'] })
  .use(auth())
  .get('/', () => UsersController.getUsers(), {
    detail: { summary: 'Listar usuários', description: 'Todos os usuários, na ordem em que foram criados.', security },
    response: {
      200: t.Object({ success: t.Literal(true), users: t.Array(UserSchema), count: t.Number() }),
      401: loggedOut,
    },
  })

  .get(
    '/:id',
    async ({ params, status }) => {
      const id = Number(params.id)
      if (!Number.isFinite(id)) return status(400, invalidId)
      const result = await UsersController.getUserById(id)
      return result.success ? result : status(404, failure(result.error))
    },
    {
      detail: { summary: 'Buscar usuário', description: 'Um usuário pelo id.', security },
      params: UserParams,
      response: {
        200: t.Object({ success: t.Literal(true), user: UserSchema }),
        400: ErrorSchema('O id não é um número'),
        401: loggedOut,
        404: ErrorSchema('Não há usuário com esse id'),
      },
    },
  )

  .post(
    '/',
    async ({ body, status }) => {
      const result = await UsersController.createUser({ name: body.name.trim(), email: body.email.trim() })
      return result.success
        ? status(201, { success: true, user: result.user, message: result.message })
        : status(409, failure(result.error))
    },
    {
      detail: { summary: 'Criar usuário', description: 'Cria um usuário. O e-mail não pode estar em uso.', security },
      body: t.Object({ name, email }),
      response: {
        201: t.Object(
          { success: t.Literal(true), user: UserSchema, message: t.String() },
          { description: 'Usuário criado' },
        ),
        401: loggedOut,
        409: ErrorSchema('O e-mail já está em uso'),
      },
    },
  )

  .put(
    '/:id',
    async ({ params, body, status }) => {
      const id = Number(params.id)
      if (!Number.isFinite(id)) return status(400, invalidId)
      const result = await UsersController.updateUser(id, {
        ...(body.name !== undefined && { name: body.name.trim() }),
        ...(body.email !== undefined && { email: body.email.trim() }),
      })
      return result.success ? result : status(result.status, failure(result.error))
    },
    {
      detail: {
        summary: 'Alterar usuário',
        description: 'Troca o nome, o e-mail ou os dois; o que não vier fica como está.',
        security,
      },
      params: UserParams,
      body: t.Object({ name: t.Optional(name), email: t.Optional(email) }, { minProperties: 1 }),
      response: {
        200: t.Object({ success: t.Literal(true), user: UserSchema }),
        400: ErrorSchema('O id não é um número'),
        401: loggedOut,
        404: ErrorSchema('Não há usuário com esse id'),
        409: ErrorSchema('O e-mail já está em uso'),
      },
    },
  )

  .delete(
    '/:id',
    async ({ params, status }) => {
      const id = Number(params.id)
      if (!Number.isFinite(id)) return status(400, invalidId)
      const result = await UsersController.deleteUser(id)
      return result.success ? result : status(404, failure(result.error))
    },
    {
      detail: { summary: 'Remover usuário', description: 'Remove o usuário. Não dá para desfazer.', security },
      params: UserParams,
      response: {
        200: t.Object({ success: t.Literal(true), message: t.String() }),
        400: ErrorSchema('O id não é um número'),
        401: loggedOut,
        404: ErrorSchema('Não há usuário com esse id'),
      },
    },
  )
