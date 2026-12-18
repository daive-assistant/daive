/**
 * `directory` as a `file:` URL, as Node writes one in a stack (`pathToFileURL`): its path set on a
 * URL, which encodes it as a path. A path of Windows (`C:\\…`) gets its slashes.
 */
const urlOf = (directory: string): string => {
  const slashed = directory.replaceAll("\\", "/")
  const url = new URL("file:///")
  url.pathname = slashed.replaceAll("%", "%25")
  return url.href.replace(/\/$/, "")
}

/** A place of a stack inside `directory`: its file (`file:` URL or path), its line. */
const placesIn = (stack: string, directory: string): string | null => {
  const url = urlOf(directory)
  const sep = directory.includes("\\") && !directory.includes("/") ? "\\" : "/"
  for (const line of stack.split("\n")) {
    for (const prefix of [`${url}/`, `${directory}${sep}`]) {
      const at = line.indexOf(prefix)
      if (at === -1) continue
      const found = /^([^\s?:()]+)(?:\?[^\s:()]*)?:(\d+)/.exec(line.slice(at + prefix.length))
      if (found === null) continue
      const [, file = "", row = ""] = found
      const named = prefix === `${url}/` ? decodeURIComponent(file) : file
      return `${named.split(sep).join("/")}:${row}`
    }
  }
  return null
}

/**
 * An error of the plugin in `directory` as one line: its message (named as Node names it:
 * `SyntaxError: …`), then the first place of its stack inside `directory`, as
 * `src/server/sync.ts:88`, without the generation; the message alone when there is none. Pure.
 */
export const errorLineOf = (error: unknown, directory: string): string => {
  if (!(error instanceof Error)) return (String(error).split("\n")[0] ?? "").trim()
  const message = (error.message.split("\n")[0] ?? "").trim()
  const named = error.name !== "" && error.name !== "Error" ? `${error.name}: ${message}` : message
  const place = typeof error.stack === "string" ? placesIn(error.stack, directory) : null
  return place === null ? named : `${named} (${place})`
}
