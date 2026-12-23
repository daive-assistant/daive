import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import type { BridgeType } from "./bridge.ts"
import { typesOf } from "./bridge.ts"
import type { CodeChange } from "./protocol.ts"
import type { CodeDigests } from "./vaultFile.ts"

/** A plugin of the project that brings types of bridge, and the file that exports them. */
export interface BridgeEntry {
  readonly plugin: string
  readonly file: string
}

/** What runs beside the values: the keeper's own files, and those of the bridges. */
export interface KeeperCode {
  /** Read from the disk each time. */
  readonly digests: () => CodeDigests
  /** Loaded once the code was accepted, never again: a file changed since waits for the next run. */
  readonly load: () => Promise<ReadonlyMap<string, BridgeType>>
}

const CODE = /\.(?:[cm]?[jt]s|json)$/
const TEST = /\.test\.[cm]?[jt]s$/

const filesUnder = (folder: string): ReadonlyArray<string> =>
  readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) => {
      const file = join(folder, entry.name)
      if (entry.isDirectory()) return filesUnder(file)
      return CODE.test(entry.name) && !TEST.test(entry.name) && !entry.name.endsWith(".d.ts")
        ? [file]
        : []
    })
    .toSorted()

const digestsOf = (label: string, folder: string): ReadonlyArray<readonly [string, string]> =>
  filesUnder(folder).map((file) => [
    `${label}/${relative(folder, file).split(sep).join("/")}`,
    createHash("sha256").update(readFileSync(file)).digest("hex"),
  ])

export const keeperCode = (entries: ReadonlyArray<BridgeEntry>): KeeperCode => ({
  digests: () =>
    Object.fromEntries([
      ...digestsOf("keeper", dirname(fileURLToPath(import.meta.url))),
      ...entries.flatMap(({ plugin, file }) => digestsOf(plugin, dirname(file))),
    ]),
  load: async () => {
    const found = new Map<string, BridgeType>()
    for (const { plugin, file } of entries) {
      const module: { readonly default?: unknown } = await import(pathToFileURL(file).href)
      for (const type of typesOf(file, module)) found.set(`${plugin}/${type.type}`, type)
    }
    return found
  },
})

export const changesBetween = (
  before: CodeDigests,
  now: CodeDigests,
): ReadonlyArray<CodeChange> => [
  ...Object.keys(now).flatMap((file): ReadonlyArray<CodeChange> => {
    if (!Object.hasOwn(before, file)) return [{ file, change: "added" }]
    return before[file] === now[file] ? [] : [{ file, change: "changed" }]
  }),
  ...Object.keys(before)
    .filter((file) => !Object.hasOwn(now, file))
    .map((file): CodeChange => ({ file, change: "removed" })),
]
