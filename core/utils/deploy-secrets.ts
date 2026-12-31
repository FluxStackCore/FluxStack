/**
 * O que quem está com o site aberto perde numa troca de versão, por falta de uma chave fixa. Avisa e liga assim
 * mesmo: o site funciona. Guia: https://github.com/FluxStackCore/FluxStack/blob/main/LLMD/resources/deploy.md
 */
const LOST_WITHOUT = {
  LIVE_STATE_SECRET: 'cada vez que o servidor liga, as telas abertas perdem o estado dos Live Components',
  RSC_ACTIONS_KEY: 'a cada build novo, um formulário que já estava aberto pode falhar ao ser enviado',
}

export function deploySecretWarnings(env: Record<string, string | undefined> = process.env): string[] {
  if (env.NODE_ENV !== 'production') return []
  return Object.entries(LOST_WITHOUT)
    .filter(([name]) => !env[name]?.trim() && !(name === 'RSC_ACTIONS_KEY' && env.RSC_ENABLED === 'false'))
    .map(([name, loss]) => `Sem ${name}, ${loss}. Gere uma chave e guarde: openssl rand -base64 32`)
}
