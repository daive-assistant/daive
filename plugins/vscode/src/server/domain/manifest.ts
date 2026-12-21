import { createHash } from "node:crypto"
import { stripTypeScriptTypes } from "node:module"
import { type AnyCatalog, CatalogRegistry } from "@daive/sdk/i18n"

/**
 * The Daive extension, without a build step: its `package.json`, its entry `extension.cjs` (a
 * string of this file), the runtime's modules (`src/runtime/*`, found by their URL), its words
 * rendered in English. Its version is its hash: the same files, the same hash. Pure.
 */

/** Who publishes it and its name: VS Code knows it as `daive.daive-companion`. */
export const COMPANION_PUBLISHER = "daive"
export const COMPANION_NAME = "daive-companion"

/** The oldest VS Code it says it runs on (not verified, « Risques »). */
export const COMPANION_ENGINE = "^1.90.0"

/** The modules of `src/runtime/` the package carries; never `fakes/`. */
export const RUNTIME_FILES = [
  "main",
  "api",
  "wire",
  "client",
  "marks",
  "why",
  "follow",
  "problems",
] as const

/** The command `⌥D` runs: the runtime's `MENTION_COMMAND`. */
export const MENTION_COMMAND = "daive.mention"

/** The command `⌘E` runs beside the conversation: the runtime's `BACK_COMMAND`. */
export const BACK_COMMAND = "daive.back"

/** The context key set beside the conversation alone: the runtime's `BESIDE_CONTEXT`. */
export const BESIDE_CONTEXT = "daive.beside"

/**
 * The commands of « Why is this line here? » (the runtime's `why.ts`), each with the key of its
 * title: `⌥⇧D` opens the « why » of the cursor's line; the three others are the hover's links.
 */
export const WHY_COMMANDS = [
  { command: "daive.why", title: "command.why" },
  { command: "daive.show", title: "command.show" },
  { command: "daive.showChange", title: "command.change" },
  { command: "daive.ask", title: "command.ask" },
] as const

/**
 * The entry VS Code loads: it requires the API and hands it to `main.js`, an ES module, by an
 * `import()`. Written here, so that no file of the runtime imports `vscode`.
 */
export const EXTENSION_CJS = `"use strict"
const vscode = require("vscode")
let main = null
exports.activate = (context) => import("./main.js").then((loaded) => { main = loaded; return loaded.activate(vscode, context) })
exports.deactivate = () => main?.deactivate()
`

/**
 * The URL of each module of the runtime, from the URL of the file that asks (a file two folders
 * down from `src`, as `src/server/application/*.ts`), under that file's own extension: `.ts` in a
 * checkout, `.js` in a package, whose build mirrors `src` into `dist`.
 */
export const runtimeUrlsOf = (askerUrl: string): Readonly<Record<string, string>> => {
  const { pathname } = new URL(askerUrl)
  const extension = /\.[cm]?[jt]s$/.exec(pathname)?.[0] ?? ".js"
  return Object.fromEntries(
    RUNTIME_FILES.map((name) => [
      name,
      new URL(`../../runtime/${name}${extension}`, askerUrl).href,
    ]),
  )
}

/**
 * A module of the runtime as the package carries it: its types stripped when it is TypeScript,
 * and its relative imports of `./x.ts` made `./x.js`.
 */
export const moduleOf = (source: string, typescript: boolean): string => {
  const code = typescript ? stripTypeScriptTypes(source, { mode: "strip" }) : source
  return code.replace(/(from\s+|import\s*\(\s*)(["'])(\.{1,2}\/[^"']+)\.ts\2/g, "$1$2$3.js$2")
}

/** The names a message function reads, found by calling it with a recorder; none for a string. */
const paramsOf = (catalog: AnyCatalog, key: string): ReadonlyArray<string> => {
  const message = catalog.messages.en[key]
  if (typeof message !== "function") return []
  const names = new Set<string>()
  const recorder = new Proxy(
    {},
    {
      get: (_, name) => {
        if (typeof name === "string") names.add(name)
        return ""
      },
    },
  )
  try {
    ;(message as (params: unknown, f: unknown) => string)(recorder, {})
  } catch {
    // A message that needs more than text is not one of the extension's.
  }
  return [...names]
}

/**
 * Every word of `catalog` (`vscode.companion`), in English, by its key: a parameter stays
 * `{name}`, which the runtime fills. Rendered with `CatalogRegistry`, as the interface does.
 */
export const wordsOf = (catalog: AnyCatalog): Readonly<Record<string, string>> => {
  const registry = new CatalogRegistry({ warn: () => {} })
  registry.register(catalog)
  return Object.fromEntries(
    Object.keys(catalog.messages.en)
      .sort()
      .map((key) => [
        key,
        registry.format(
          catalog,
          key,
          Object.fromEntries(paramsOf(catalog, key).map((name) => [name, `{${name}}`])),
          "en",
        ),
      ]),
  )
}

/** The words VS Code itself reads from the package (`%key%` of its `package.json`). */
const NLS_KEYS = [
  "description",
  "command.mention",
  "command.back",
  ...WHY_COMMANDS.map(({ title }) => title),
]

/** The extension's `package.json`: what VS Code reads of it, and its hash (`daive.hash`). */
export const packageJsonOf = (hash: string): string =>
  `${JSON.stringify(
    {
      name: COMPANION_NAME,
      publisher: COMPANION_PUBLISHER,
      displayName: "Daive",
      description: "%description%",
      version: "1.0.0",
      type: "module",
      main: "./extension.cjs",
      engines: { vscode: COMPANION_ENGINE },
      activationEvents: ["onStartupFinished"],
      extensionKind: ["workspace"],
      daive: { hash },
      contributes: {
        commands: [
          { command: MENTION_COMMAND, title: "%command.mention%" },
          { command: BACK_COMMAND, title: "%command.back%", enablement: BESIDE_CONTEXT },
          ...WHY_COMMANDS.map(({ command, title }) => ({ command, title: `%${title}%` })),
        ],
        keybindings: [
          {
            command: MENTION_COMMAND,
            key: "alt+d",
            mac: "alt+d",
            when: "editorTextFocus",
          },
          {
            command: BACK_COMMAND,
            key: "ctrl+e",
            mac: "cmd+e",
            when: BESIDE_CONTEXT,
          },
          {
            command: "daive.why",
            key: "alt+shift+d",
            mac: "alt+shift+d",
            when: "editorTextFocus",
          },
        ],
        menus: {
          "editor/context": [{ command: MENTION_COMMAND, group: "daive", when: "editorTextFocus" }],
        },
      },
    },
    null,
    2,
  )}\n`

/** The package of the extension: its files by their path in it, and its hash. */
export interface CompanionPackage {
  readonly hash: string
  readonly files: ReadonlyMap<string, string>
}

/**
 * The package, from the runtime's modules as it carries them (`moduleOf`, by name) and its words:
 * the hash is the 12 first hexadecimal characters of the `sha256` of every file but its
 * `package.json`, which then says it.
 */
export const companionPackageOf = (
  modules: Readonly<Record<string, string>>,
  words: Readonly<Record<string, string>>,
): CompanionPackage => {
  const nls = Object.fromEntries(NLS_KEYS.map((key) => [key, words[key] ?? key]))
  const content = new Map<string, string>([
    ["extension.cjs", EXTENSION_CJS],
    ["words.json", `${JSON.stringify(words, null, 2)}\n`],
    ["package.nls.json", `${JSON.stringify(nls, null, 2)}\n`],
    ...Object.entries(modules).map(([name, code]) => [`${name}.js`, code] as const),
  ])
  const hasher = createHash("sha256")
  for (const path of [...content.keys()].sort()) {
    hasher.update(`${path}\0${content.get(path) ?? ""}\0`)
  }
  const hash = hasher.digest("hex").slice(0, 12)
  return { hash, files: new Map([["package.json", packageJsonOf(hash)], ...content]) }
}
