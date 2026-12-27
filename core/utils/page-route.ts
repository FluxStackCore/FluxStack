/** Quais endereços são páginas. Usado pelo rscPlugin e pela navegação no navegador. */
const ASSET_EXT =
  /\.(js|mjs|ts|tsx|jsx|css|map|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|eot|wasm|txt|xml|webmanifest|pdf|zip|csv|mp3|mp4|webm|ogg|wav)$/i
const PASSTHROUGH_PREFIXES = ['/@', '/src/', '/node_modules/', '/api', '/swagger', '/__plugins']

export function isPageRoute(path: string): boolean {
  if (ASSET_EXT.test(path)) return false
  return !PASSTHROUGH_PREFIXES.some((p) => path === p || path.startsWith(p))
}
