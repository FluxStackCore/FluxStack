// Diz quem carregou esta configuração e sai antes de o Vite montar qualquer coisa.
console.log(`RUNTIME=${process.versions.bun ? 'bun' : 'node'}`)
process.exit(0)
