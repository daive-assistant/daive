import * as monaco from "monaco-editor/editor"
import "monaco-editor/languages/definitions/register.all"
import { monacoLanguage, monacoLine, type Token } from "../content/codeTokens.ts"

/**
 * The colors of a language `codeTokens` does not know, from Monaco's grammars (Rust, Go, YAML,
 * SQL, CSS…): loaded on demand by `CodeBlock`, each grammar the first time a block needs it.
 * Tokenizing runs on the page, without a worker or an editor.
 */

/** `source`'s lines, each cut into tokens, when `name` (a fence's language) is one Monaco knows. */
export const monacoLines = async (
  name: string,
  source: string,
): Promise<ReadonlyArray<ReadonlyArray<Token>> | null> => {
  const id = monacoLanguage(name, monaco.languages.getLanguages())
  if (id === null) return null
  // `tokenize` does not wait for the grammar: `colorize` loads it.
  await monaco.editor.colorize("", id, {})
  const lines = source.split(/\r\n|\r|\n/)
  return monaco.editor
    .tokenize(source, id)
    .map((tokens, index) => monacoLine(lines[index] ?? "", tokens))
}
