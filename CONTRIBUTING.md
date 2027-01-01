# Como contribuir

Obrigado por querer ajudar. O FluxStack é mantido por uma pessoa: mudanças pequenas e bem explicadas entram
rápido; mudanças grandes precisam de conversa antes.

## Antes de escrever código

- **Defeito:** abra uma issue com a versão, o que você fez, o que esperava e o que aconteceu. Um projeto mínimo
  ou um teste que falha vale mais que uma descrição longa.
- **Recurso novo ou mudança de API:** abra uma issue primeiro e espere a resposta. Um pull request grande, sem
  conversa antes, provavelmente será recusado.
- **Falha de segurança:** não abra issue. Veja [SECURITY.md](./SECURITY.md).

## Preparar

Precisa do [Bun](https://bun.sh) e do Git.

```bash
git clone https://github.com/FluxStackCore/FluxStack
cd FluxStack
bun install
bun run dev          # http://localhost:3000
```

## Conferir antes de enviar

```bash
bun run lint         # Biome
bunx tsc --noEmit    # tipos
bun run check:strict # tipos com regras mais rígidas em core/ e nos testes
bun run check:any    # falha se surgir um `any` novo
bunx vitest run      # testes unitários e de integração
bun run build        # build de produção
```

Mexeu em página, navegação ou tempo real? Rode também `bun run test:e2e` (Playwright). Mudou contas, sessões ou tarefas? Os testes do
Postgres pedem um servidor: o começo de `tests/fixtures/postgres.ts` diz como ligar. O CI roda tudo isso de novo.

Mexeu no caminho de uma página ou no build? `bun run check:speed` mede este código e a última versão do npm lado a lado, em
cerca de um minuto e meio: o começo de `scripts/check-speed.ts` diz como ler o resultado.

## Regras do código

- Correção vem com um teste que falha antes e passa depois.
- Sem `any`, e sem escrever à mão um tipo que o Eden Treaty já infere.
- Variável de ambiente só por `config/`; nada de `process.env` em `app/`.
- Toda rota declara entrada, resposta por status e documentação (`detail`).
- `app/` e `config/` são copiados para os projetos novos. Um exemplo ruim ali vira código ruim em todos: capriche neles.
- `core/` é publicado como o pacote `fluxstack`. Uma correção (1.27.1) chega só por ele, com `bun update`: não pode
  depender de mudança em `app/` ou `config/`, que ficam como estavam no projeto.
- O `core/` não pode contar com a pasta em que está, nem importar arquivo do projeto: as regras e os testes que as
  conferem estão em [`specs/00-overview.md`](./specs/00-overview.md#o-core-não-depende-de-onde-está). Import novo de
  biblioteca no `core/`, ou versão nova, vai também em `core/package.json`.
- Mensagens, comentários e guias novos em português; o `README.md` é em inglês. Códigos de erro (`NOT_FOUND`) não se traduzem.

## O pull request

- Um assunto por pull request, a partir da `main`.
- Mensagem de commit no formato `tipo(área): o que mudou`, por exemplo `fix(cache): página por pessoa não entra no cache`.
- Diga o que mudou, por quê e como você testou.
- Mudança que quem usa percebe ganha uma linha no `CHANGELOG.md`. Se ela pede ajuste em projetos existentes, a
  linha vai em **Mudanças que pedem atenção ao atualizar** (veja [VERSIONS.md](./VERSIONS.md)).

Ao contribuir, você concorda que o seu código fica sob a licença MIT do projeto.

## Dúvidas

Dúvida de uso também vai numa issue. A resposta pode levar alguns dias.
