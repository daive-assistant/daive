import { registerHooks } from "node:module"
import { isAbsolute, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

/**
 * How a plugin's code is imported again: Node keeps one module per URL, and loads another when the
 * query differs. The loader puts `?daive-generation=N` on the plugin's entry alone; this hook gives
 * each module of the same folder that it imports the generation of the module that imports it.
 * A version thus always stays with its own files, even through a late `import()` once the next
 * one failed; what lies outside the folder (the SDK, `effect`, `node_modules`) keeps its identity.
 */

/** An error of a plugin's code as one line: what the loader refuses with. */
export { errorLineOf } from "../domain/errorLine.ts"

/** The query parameter that tells one generation of a plugin's modules from the next. */
export const GENERATION_PARAM = "daive-generation"

/** The generation `url` carries, `null` when none or when it is no URL. */
const generationOf = (url: string): string | null => {
  try {
    return new URL(url).searchParams.get(GENERATION_PARAM)
  } catch {
    return null
  }
}

/** The path of the `file:` URL `url`, without its query: `null` for any other. */
const pathOf = (url: string): string | null => {
  if (!url.startsWith("file:")) return null
  try {
    const parsed = new URL(url)
    parsed.search = ""
    parsed.hash = ""
    return fileURLToPath(parsed)
  } catch {
    return null
  }
}

/** `path` from `folder`, when inside it and outside its `node_modules`; `null` otherwise. */
const insideOf = (path: string, folder: string): string | null => {
  const inside = relative(folder, path)
  if (inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
    return null
  }
  return inside.split(sep).includes("node_modules") ? null : inside
}

/**
 * `url` with the generation of `parent`, when both are `file:` URLs of one of `folders` (the same
 * one), `url` outside its `node_modules`, and `parent` has a generation; `url` as it is otherwise.
 * Pure.
 */
export const inheritedUrl = (
  url: string,
  parent: string | undefined,
  folders: ReadonlyArray<string>,
): string => {
  if (parent === undefined) return url
  const generation = generationOf(parent)
  if (generation === null) return url
  const path = pathOf(url)
  const parentPath = pathOf(parent)
  if (path === null || parentPath === null) return url
  const shared = folders.some(
    (folder) => insideOf(path, folder) !== null && insideOf(parentPath, folder) !== null,
  )
  if (!shared) return url
  const next = new URL(url)
  next.searchParams.set(GENERATION_PARAM, generation)
  return next.href
}

/** The folders the hook of this process serves, once it is installed. */
let hooked: Array<string> | null = null

/**
 * Installs the resolve hook (`module.registerHooks`), once per process: each module Node resolves
 * gets the `inheritedUrl` of what it resolved and of its parent. Installed again, it serves the
 * folders given too.
 */
export const installGenerationHook = (folders: ReadonlyArray<string>): void => {
  if (hooked !== null) {
    for (const folder of folders) if (!hooked.includes(folder)) hooked.push(folder)
    return
  }
  const served = [...folders]
  hooked = served
  registerHooks({
    resolve: (specifier, context, nextResolve) => {
      const resolved = nextResolve(specifier, context)
      const url = inheritedUrl(resolved.url, context.parentURL, served)
      return url === resolved.url ? resolved : { ...resolved, url }
    },
  })
}
