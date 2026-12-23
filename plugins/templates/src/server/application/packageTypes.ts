import { PluginContext } from "@daive/sdk/server"
import { Effect, FileSystem, Option, Path, Schema } from "effect"
import type { PackageTypes } from "../../shared/packages.ts"
import { installedAt, projectPackages } from "./projectPackages.ts"

/** The most declarations given for one package, those it needs included. */
export const TYPES_LIMITS = { files: 1_500, bytes: 4 * 1024 * 1024 } as const

/** What TypeScript reads of a `package.json` to find declarations: nothing else is given. */
const FOR_TYPES = [
  "name",
  "version",
  "type",
  "main",
  "types",
  "typings",
  "exports",
  "typesVersions",
]

const Manifest = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown))
const decodeManifest = Schema.decodeUnknownOption(Manifest)

/**
 * What a package needs and the editor has otherwise, or not at all: React's declarations are the
 * editor's own, and a view does not run in Node.
 */
const LEFT_OUT: ReadonlySet<string> = new Set([
  "react",
  "react-dom",
  "@types/react",
  "@types/react-dom",
  "@types/node",
])

const NAME = /^(?:@[\w~-][\w.~-]*\/)?[\w~-][\w.~-]*$/

/** `@types/scope__flow` holds the declarations of `@scope/flow`. */
const typesNameOf = (name: string) => `@types/${name.replace(/^@/, "").replace("/", "__")}`
const typedNameOf = (name: string) =>
  name.startsWith("@types/") ? name.slice("@types/".length).replace(/^(.+?)__/, "@$1/") : name

/** A package read: what TypeScript needs of it, and the packages it says it needs. */
interface Read {
  readonly files: ReadonlyArray<{ readonly path: string; readonly content: string }>
  readonly bytes: number
  readonly needs: ReadonlyArray<string>
}

/**
 * The declarations of the package in `folder`, at most `room` of them: its `.d.ts` files and its
 * `package.json`, no link followed nor a `node_modules` of its own. `null`: none, or more.
 */
const readPackage = Effect.fnUntraced(function* (
  folder: string,
  room: { readonly files: number; readonly bytes: number },
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const textOf = (at: string) =>
    fs.readFileString(path.join(folder, at)).pipe(Effect.orElseSucceed(() => null))
  const manifest = decodeManifest(yield* textOf("package.json"))
  if (Option.isNone(manifest)) return null
  const found: Array<string> = []
  let bytes = 0
  const fits = () => found.length <= room.files && bytes <= room.bytes
  const visit = (relative: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const names = yield* fs
        .readDirectory(path.join(folder, relative))
        .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
      const here = new Set(names)
      for (const name of names.toSorted()) {
        if (!fits()) return
        if (name === "node_modules" || name.startsWith(".")) continue
        const at = relative === "" ? name : `${relative}/${name}`
        const declares = /\.d\.[cm]?ts$/.test(name)
        // The same again for `require`, which no view calls.
        if (name.endsWith(".d.cts") && here.has(name.replace(/\.cts$/, ".ts"))) continue
        if (!declares && /\.(?:[cm]?[jt]sx?|json|map|css|md)$/.test(name)) continue
        const info = yield* fs.lstat(path.join(folder, at)).pipe(Effect.orElseSucceed(() => null))
        if (info?.type === "Directory") yield* visit(at)
        else if (info?.type === "File" && declares) {
          found.push(at)
          bytes += Number(info.size)
        }
      }
    })
  yield* visit("")
  if (found.length === 0 || !fits()) return null
  const texts = yield* Effect.forEach(
    found,
    (at) => Effect.map(textOf(at), (content) => ({ path: at, content: content ?? "" })),
    { concurrency: 16 },
  )
  const { dependencies, peerDependencies } = manifest.value
  const names = [dependencies, peerDependencies].flatMap((one) =>
    typeof one === "object" && one !== null ? Object.keys(one) : [],
  )
  const read: Read = {
    files: [
      {
        path: "package.json",
        content: JSON.stringify(
          Object.fromEntries(
            Object.entries(manifest.value).filter(([key]) => FOR_TYPES.includes(key)),
          ),
        ),
      },
      ...texts,
    ],
    bytes,
    // Of what it needs, only what its declarations name.
    needs: [...new Set(names)].filter((name) => {
      if (LEFT_OUT.has(name) || !NAME.test(name)) return false
      const typed = typedNameOf(name)
      return texts.some(({ content }) =>
        [`"${typed}"`, `'${typed}'`, `"${typed}/`, `'${typed}/`].some((one) =>
          content.includes(one),
        ),
      )
    }),
  }
  return read
})

/**
 * The declarations of the package `name` of the project in `folder`, with those of the packages
 * they need as far as there is room, in a `node_modules` inside its own: a view still cannot
 * import these. `null` when it is not installed.
 */
const typesOf = Effect.fnUntraced(function* (name: string, folder: string) {
  const untyped: PackageTypes = { name, files: [] }
  // A view has Daive's `react-dom`, installed in the project or not.
  if (LEFT_OUT.has(name)) return untyped
  const place = yield* installedAt(name, folder)
  if (place === null) return null
  const room = { files: TYPES_LIMITS.files, bytes: TYPES_LIMITS.bytes }
  const files: Array<{ readonly path: string; readonly content: string }> = []
  const add = (at: string, read: Read) => {
    room.files -= read.files.length
    room.bytes -= read.bytes
    for (const one of read.files) files.push({ path: `${at}/${one.path}`, content: one.content })
  }
  // Its own declarations, or those written for it apart.
  const own = yield* readPackage(place, room)
  const apart = typesNameOf(name)
  const from = own === null ? yield* installedAt(apart, folder) : place
  const first = own ?? (from === null ? null : yield* readPackage(from, room))
  if (first === null || from === null) return untyped
  const root = own === null ? apart : name
  add(root, first)
  const seen = new Set([name, apart])
  const queue = first.needs.map((one) => ({ name: one, from }))
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (seen.has(next.name)) continue
    seen.add(next.name)
    const at = yield* installedAt(next.name, next.from)
    const read = at === null ? null : yield* readPackage(at, room)
    if (at === null || read === null) continue
    add(`${root}/node_modules/${next.name}`, read)
    queue.push(...read.needs.map((one) => ({ name: one, from: at })))
  }
  const typed: PackageTypes = { name, files }
  return typed
})

/** The declarations of those of `names` the project lists and has installed (`ListPackageTypes`). */
export const packageTypes = Effect.fn("templates.packageTypes")(function* (
  names: ReadonlyArray<string>,
) {
  const context = yield* PluginContext
  const path = yield* Path.Path
  const folder = path.dirname(context.authoredDirectory)
  const listed = new Set((yield* projectPackages(folder)).names)
  // The editor has React's own.
  const asked = [...new Set(names)].filter((name) => listed.has(name) && name !== "react")
  const read = yield* Effect.forEach(asked, (name) => typesOf(name, folder))
  return read.filter((one) => one !== null)
})
