/** `text` with its line ends read as LF. */
const lf = (text: string): string => text.replaceAll("\r\n", "\n")

/**
 * The line where `find.text` starts, plus `find.offset`, when it is found exactly once; else null.
 * CRLF read as LF.
 */
export const locate = (
  text: string,
  find: { readonly text: string; readonly offset: number },
): number | null => {
  const haystack = lf(text)
  const needle = lf(find.text)
  if (needle === "") return null
  const first = haystack.indexOf(needle)
  if (first === -1 || haystack.indexOf(needle, first + 1) !== -1) return null
  let line = 1
  for (
    let at = haystack.indexOf("\n");
    at !== -1 && at < first;
    at = haystack.indexOf("\n", at + 1)
  ) {
    line++
  }
  return Math.max(1, line + find.offset)
}
