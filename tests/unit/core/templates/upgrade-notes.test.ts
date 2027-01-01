import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { projectNotes, tagProblems, type ProjectFacts } from '@core/templates/upgrade-notes'

const facts = (extra: Partial<ProjectFacts> = {}): ProjectFacts => ({
  mode: 'ssr',
  db: undefined,
  target: '1.26.0',
  changed: [],
  code: '',
  scripts: [],
  pending: [],
  env: new Map(),
  exists: () => false,
  ...extra,
})

const changelog = `## [1.26.0]
### Mudanças que pedem atenção ao atualizar
- Sem marca: vale para todos. Segunda frase. <!-- upgrade: precisa -->
- Quem mudou \`main.tsx\` acrescenta uma linha. O resto vem sozinho. <!-- upgrade: precisa; mudou=src/main.tsx -->
- Apague \`JWT_SECRET\`. Nada o lê. <!-- upgrade: precisa; env=JWT_SECRET,MAIL_* -->
- Proxy conta do fim. Só para quem confia nele. <!-- upgrade: precisa; env=TRUST_PROXY=true -->
- Tabelas vão para migrações. <!-- upgrade: precisa; banco=sqlite; mudou=app/server/db/index.ts -->
- \`toResponse()\` saiu. <!-- upgrade: precisa; usa=toResponse( -->
- O comando \`faz:antigo\` saiu. <!-- upgrade: precisa; script=faz:antigo -->
- Plugin que manda texto. <!-- upgrade: precisa; lista=hooks.register -->
- Ponha o cabeçalho no seu layout. <!-- upgrade: precisa; tem=app/client/src/pages/_layout.tsx -->
- As sessões gravadas deixam de valer. As pessoas entram de novo. <!-- upgrade: saber; frases=2 -->
- O build confere os tipos. <!-- upgrade: acusa -->
- Como atualizar. <!-- upgrade: nunca -->
- (SPA) Só no SPA. <!-- upgrade: saber -->
## [1.25.0]
### Mudanças que pedem atenção ao atualizar
- Precisa do Live 0.12.2. <!-- upgrade: saber; alvo=1.25.0 -->
- Linha antiga, sem marca nenhuma. Com detalhe.
`

describe('projectNotes', () => {
  it('sem nada no projeto, sobra o que vale para todos, em dois grupos, e a conta do que as conferências acusam', () => {
    expect(projectNotes(changelog, '1.23.2', '1.26.0', facts())).toEqual({
      must: ['Sem marca: vale para todos.', 'Linha antiga, sem marca nenhuma.'],
      know: ['As sessões gravadas deixam de valer. As pessoas entram de novo.'],
      checked: 1,
    })
  })

  it('cada condição mostra a linha só no projeto em que ela vale', () => {
    const shown = (extra: Partial<ProjectFacts>) => projectNotes(changelog, '1.25.0', '1.26.0', facts(extra)).must
    expect(shown({ changed: ['app/client/src/main.tsx'] })).toContain('Quem mudou `main.tsx` acrescenta uma linha.')
    expect(shown({ env: new Map([['JWT_SECRET', 'x']]) })).toContain('Apague `JWT_SECRET`.')
    expect(shown({ env: new Map([['MAIL_HOST', 'smtp']]) })).toContain('Apague `JWT_SECRET`.')
    expect(shown({ env: new Map([['JWT_SECRET', '']]) })).not.toContain('Apague `JWT_SECRET`.')
    expect(shown({ env: new Map([['TRUST_PROXY', 'false']]) })).not.toContain('Proxy conta do fim.')
    expect(shown({ env: new Map([['TRUST_PROXY', 'true']]) })).toContain('Proxy conta do fim.')
    expect(shown({ code: 'return erro.toResponse()' })).toContain('`toResponse()` saiu.')
    expect(shown({ scripts: ['bun run cli faz:antigo Placar'] })).toContain('O comando `faz:antigo` saiu.')
    // O texto num arquivo de código não é um script do package.json
    expect(shown({ scripts: ['bun run cli faz:novo'], code: 'faz:antigo' })).not.toContain(
      'O comando `faz:antigo` saiu.',
    )
    expect(shown({ pending: ['  plugins/a.ts:1  hooks.register(a, b)'] })).toContain('Plugin que manda texto.')
    expect(shown({ code: 'hooks.register(a, b)' })).not.toContain('Plugin que manda texto.')
    expect(shown({ exists: (path) => path === 'app/client/src/pages/_layout.tsx' })).toContain(
      'Ponha o cabeçalho no seu layout.',
    )
    // O banco é o âmbito; a mudança no arquivo, a evidência: precisa dos dois
    expect(shown({ changed: ['app/server/db/index.ts'] })).not.toContain('Tabelas vão para migrações.')
    expect(shown({ db: 'sqlite' })).not.toContain('Tabelas vão para migrações.')
    expect(shown({ db: 'sqlite', changed: ['app/server/db/index.ts'] })).toContain('Tabelas vão para migrações.')
  })

  it('modo e versão de chegada', () => {
    expect(projectNotes(changelog, '1.25.0', '1.26.0', facts({ mode: 'spa' })).know).toContain('Só no SPA.')
    expect(projectNotes(changelog, '1.24.0', '1.25.0', facts({ target: '1.25.0' })).know).toEqual([
      'Precisa do Live 0.12.2.',
    ])
  })

  it('marca que ninguém entende não esconde a linha, e o teste do CHANGELOG a acusa', () => {
    const wrong = '## [1.26.0]\n### Mudanças que pedem atenção ao atualizar\n- Linha. <!-- upgrade: saber; mudo=x -->'
    expect(projectNotes(wrong, '1.25.0', '1.26.0', facts()).must).toEqual(['Linha.'])
    expect(tagProblems(wrong)).toEqual(['1.26.0: não entendo "mudo=x" em: Linha.'])
  })

  it('1.27.0: fala da pasta framework/ só a quem mudou um arquivo do framework ou importa um que saiu', () => {
    const real = readFileSync('CHANGELOG.md', 'utf-8')
    const shown = (extra: Partial<ProjectFacts>) =>
      projectNotes(real, '1.26.0', '1.27.0', facts({ target: '1.27.0', ...extra })).must
    const folder = 'app/client/src/framework'
    const moved = expect.stringMatching(/^Se você mudou um arquivo de `app\/client\/src\/framework\/`.*--theirs/)
    for (const name of ['RscLink.tsx', 'RscRoot.tsx', 'router.ts', 'params-context.ts', 'entry.browser.tsx'])
      expect(shown({ changed: [`${folder}/${name}`] }), name).toContainEqual(moved)
    // Os dois são do dono: o Git junta a mudança dele
    expect(shown({ changed: [`${folder}/LivePage.tsx`, `${folder}/LiveShell.tsx`] })).not.toContainEqual(moved)

    const internal = expect.stringMatching(/^Se o seu código importa um arquivo interno de `framework\/`/)
    for (const from of [`'../framework/router'`, `"../framework/router"`, `'@client/src/framework/payload'`])
      expect(shown({ code: `import { x } from ${from}` }), from).toContainEqual(internal)
    for (const from of [`'@core/client/framework/payload'`, `'../framework/RscLink'`])
      expect(shown({ code: `import { x } from ${from}` }), from).not.toContainEqual(internal)
  })

  it('no CHANGELOG, toda linha de atenção da 1.24.0 em diante tem marca, e todas são lidas', () => {
    const real = readFileSync('CHANGELOG.md', 'utf-8')
    const lines = real.split(/\r?\n/)
    let [version, inSection] = ['', false]
    const unmarked: string[] = []
    for (const line of lines) {
      const found = /^## \[([^\]]+)\]/.exec(line)?.[1]
      if (found) [version, inSection] = [found, false]
      else if (line.startsWith('### ')) inSection = line.startsWith('### Mudanças que pedem atenção')
      else if (
        inSection &&
        line.startsWith('- ') &&
        /^1\.(2[4-9]|[3-9]\d)\./.test(version) &&
        !line.includes('<!-- upgrade:')
      )
        unmarked.push(`${version}: ${line.slice(0, 60)}`)
    }
    expect(unmarked).toEqual([])
    expect(tagProblems(real)).toEqual([])
  })
})
