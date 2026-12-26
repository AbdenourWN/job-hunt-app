/** Prints a program's last line and then ends it. process.exit alone can cut off what was just printed. */
export function lastWords(text: string, code: number, stream: NodeJS.WriteStream = code ? process.stderr : process.stdout) {
  stream.write(`${text}\n`, () => process.exit(code));
}
