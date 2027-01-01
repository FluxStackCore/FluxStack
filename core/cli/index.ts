#!/usr/bin/env bun
/**
 * Entrada da linha de comando. Os comandos leem a configuração ao carregar: uma variável que falta no .env impediria até de
 * dizer qual é, se eles fossem importados aqui em cima.
 */
try {
  // `start` é o servidor de produção: não carrega os outros comandos nem os plugins deles.
  if (process.argv[2] === 'start' && process.argv.length === 3) {
    const { startProduction } = await import('./commands/start')
    await startProduction()
  } else {
    // Antes de carregar o resto, que já pode falhar por causa disso.
    if (['dev', 'build'].includes(process.argv[2] ?? '')) {
      const { bunProblem } = await import('./bun-version')
      const { templateProblem } = await import('./template-check')
      const problem = bunProblem() ?? templateProblem()
      if (problem) {
        console.error(problem)
        process.exit(1)
      }
    }
    await import('./main')
  }
} catch (error) {
  const { startErrorText } = await import('../dev/boot-error')
  console.error(startErrorText(error, `bun run ${process.argv[2] ?? 'cli'}`))
  process.exit(1)
}
