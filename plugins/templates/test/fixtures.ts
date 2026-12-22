import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { textKeyOf } from "@daive/sandbox/testing"
import { Effect } from "effect"

/** The plugins a project with Templates lists: Scripts, which it needs, then itself. */
export const PLUGINS = [
  fileURLToPath(new URL("../../scripts", import.meta.url)),
  fileURLToPath(new URL("..", import.meta.url)),
]

/** The key of what `effect` was refused with, `null` when it failed otherwise. */
export const refusal = <A, E extends { readonly _tag: string }, R>(
  effect: Effect.Effect<A, E, R>,
) => Effect.map(Effect.flip(effect), textKeyOf)

/** A home of a test, and where its app keeps the templates I write and its own data. */
export const testHome = () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "daive-templates-test-")))
  return { home, templates: join(home, "authored", "templates"), outside: join(home, "outside") }
}

/** Writes `files` (relative path → text) under `root`. */
export const writeTree = (root: string, files: Readonly<Record<string, string>>) => {
  for (const [file, text] of Object.entries(files)) {
    const at = join(root, file)
    mkdirSync(dirname(at), { recursive: true })
    writeFileSync(at, text)
  }
}

export const link = (target: string, at: string) => {
  mkdirSync(dirname(at), { recursive: true })
  symlinkSync(target, at)
}

export const textAt = (path: string): string | null =>
  existsSync(path) ? readFileSync(path, "utf8") : null

/** A `template.json` with one input, `over` changed. */
export const templateText = (over: Readonly<Record<string, unknown>> = {}): string =>
  JSON.stringify({
    version: 1,
    label: "A view",
    description: "Shows a thing.",
    inputs: [{ name: "title", type: "string", label: { literal: "Title" }, default: "Hello" }],
    ...over,
  })

/** The files of a Markdown template which says `text`. */
export const markdownFiles = (text: string, over: Readonly<Record<string, unknown>> = {}) => ({
  "template.json": templateText({ format: "markdown", ...over }),
  "src/index.md": text,
})

/** A view which shows `words`, `imports` before it. */
export const viewText = (words = "Hello", imports = ""): string =>
  `${imports}\nexport default function View() { return <p>${words}</p> }\n`
