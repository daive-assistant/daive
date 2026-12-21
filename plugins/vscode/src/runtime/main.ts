/**
 * The extension's entry: `extension.cjs` (written by the server's `domain/manifest.ts`) requires
 * VS Code's API and hands it here, with its context. It runs in an editor's extension host, never
 * in Daive's server: Node alone and this folder.
 */
import { readFileSync } from "node:fs"
import { tmpdir, userInfo } from "node:os"
import type { Disposable, ExtensionContext, VsCodeApi } from "./api.ts"
import { startCompanion } from "./client.ts"

/** A JSON file of the package, beside this one. */
const readJson = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), "utf8"))

let running: Disposable | null = null

export const activate = (api: VsCodeApi, context: ExtensionContext): void => {
  const manifest = readJson("package.json") as { readonly daive?: { readonly hash?: unknown } }
  const hash = typeof manifest.daive?.hash === "string" ? manifest.daive.hash : ""
  const words = readJson("words.json") as Readonly<Record<string, string>>
  running?.dispose()
  running = startCompanion({
    api,
    hash,
    words,
    env: process.env,
    tmp: tmpdir(),
    uid: userInfo().uid,
  })
  context.subscriptions.push({ dispose: () => deactivate() })
}

export const deactivate = (): void => {
  running?.dispose()
  running = null
}
