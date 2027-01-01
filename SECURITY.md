# Segurança

## Como relatar uma falha

**Não abra uma issue pública.** Use o botão **Report a vulnerability**, na aba
[Security](https://github.com/FluxStackCore/FluxStack/security/advisories/new) deste repositório. O relato fica
visível só para você e para quem mantém o projeto.

Vale o mesmo para os pacotes `@fluxstack/live*`: relate aqui ou no repositório deles.

Ajuda muito se o relato tiver:

- a versão do FluxStack (`bun pm ls` mostra a do pacote `fluxstack`; até a 1.26, `core/utils/version.ts`) e a do Bun;
- o que um atacante consegue fazer;
- os passos, ou um script curto, que mostram o problema.

## O que esperar

O projeto é mantido por uma pessoa, no tempo livre. O compromisso é este:

| Etapa | Prazo |
| --- | --- |
| Resposta dizendo que o relato chegou | até 7 dias |
| Avaliação: é falha ou não, e a gravidade | até 14 dias |
| Correção de falha grave | assim que possível, antes de qualquer outra coisa |

A correção sai numa versão nova, com um aviso de segurança no GitHub e o seu nome nos agradecimentos, se você
quiser. Peço que não divulgue os detalhes antes dessa versão sair. Se passarem 90 dias sem correção, a decisão de
divulgar é sua.

Não há recompensa em dinheiro.

## Versões que recebem correção

Só a **versão mais recente**. Veja [VERSIONS.md](./VERSIONS.md).

Num projeto criado a partir da 1.27, o framework é o pacote `fluxstack`: `bun update fluxstack` traz a correção, e
`bunx create-fluxstack@latest upgrade`, a versão mais recente. Os mais antigos têm uma cópia do framework na pasta
`core/`, e só o `upgrade` os corrige.

## O que conta como falha do framework

- Conta: o que está em `core/` (o pacote `fluxstack`), no gerador de projetos e no código de exemplo que vai para os projetos novos
  (`app/`, `config/`), porque um exemplo inseguro vira código inseguro em todos eles.
- Não conta: configuração do seu servidor, segredos fracos no seu `.env`, e falhas em dependências que ainda não
  têm versão corrigida (relate a elas; aqui, abra uma issue comum pedindo a atualização).
