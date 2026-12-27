/** Acrescenta o plugin a PLUGINS_ALLOWED no conteúdo de um `.env`. */
export function allowPlugin(env: string, pluginName: string): string {
  const line = /^PLUGINS_ALLOWED=(.*)$/m
  const match = env.match(line)
  if (!match) return `${env}${env === '' || env.endsWith('\n') ? '' : '\n'}PLUGINS_ALLOWED=${pluginName}\n`

  const current = (match[1] ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
  if (current.includes(pluginName)) return env
  return env.replace(line, `PLUGINS_ALLOWED=${[...current, pluginName].join(',')}`)
}
