#!/usr/bin/env bun
/**
 * Entrada da linha de comando. Os comandos leem config/ ao carregar: uma variável que falta no .env impediria até de
 * dizer qual é, se eles fossem importados aqui em cima.
 */
try {
  await import('./main')
} catch (error) {
  const { startErrorText } = await import('@core/dev/boot-error')
  console.error(startErrorText(error, `bun run ${process.argv[2] ?? 'cli'}`))
  process.exit(1)
}
