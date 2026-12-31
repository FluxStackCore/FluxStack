/** Um erro no terminal: o que foi, onde (caminho clicável), o código em volta e o que fazer. */
import chalk from 'chalk'
import type { DevError, Frame, Place } from './types'

export const placeText = ({ file, line, column }: Place) => `${file}:${line}:${column}`

const frameText = (frame: Frame) => `em ${frame.fn ? `${frame.fn} ` : ''}${chalk.cyan(placeText(frame))}`

function codeText({ code = [], place }: DevError): string[] {
  const width = String(code.at(-1)?.line ?? '').length
  return code.flatMap(({ line, text }) => {
    const number = String(line).padStart(width)
    if (line !== place?.line) return [chalk.dim(`  ${number} | ${text}`)]
    const arrow = `  ${' '.repeat(width)} | ${text.slice(0, place.column - 1).replace(/\S/g, ' ')}^`
    return [`${chalk.red('>')} ${number} | ${text}`, chalk.red(arrow)]
  })
}

export function devErrorText(error: DevError): string {
  const { title, message, place, causes, diff, hint, stack } = error
  // Recuadas: o texto pode ter vindo do navegador, e não pode parecer outra linha do terminal.
  const text = `${chalk.bold(title)}: ${message}`.replace(/\n/g, '\n      ')
  const lines = [
    `${chalk.red.bold('✖')} ${text}`,
    ...(place ? [`  ${chalk.cyan(placeText(place))}`] : []),
    ...(error.code ? ['', ...codeText(error)] : []),
    ...(diff ? ['', chalk.red(`  - servidor:  ${diff.server}`), chalk.green(`  + navegador: ${diff.browser}`)] : []),
    ...(stack.length > 1 || causes.length > 0 ? [''] : []),
    // A primeira linha da pilha é o lugar que já está em cima.
    ...stack.slice(1, 6).map((frame) => `  ${frameText(frame)}`),
    ...causes.map((cause) => `  Causa: ${cause}`),
    ...(hint ? ['', `  ${chalk.yellow('O que fazer:')} ${hint}`] : []),
  ]
  return lines
    .flatMap((line) => line.split('\n'))
    .map((line) => (line.trim() ? `  ${line}` : ''))
    .join('\n')
}
