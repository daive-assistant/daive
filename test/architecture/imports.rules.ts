/**
 * Who may import whom, written as data and applied to every source file of every package, plugin
 * and project.
 *
 * A rule is a glob of files and what those files may import. The first rule that matches a file
 * is its rule; a file no rule covers is a failure too, so a new folder cannot slip through. So is
 * a rule that is the rule of no file (`idle.ts`): its folder moved, or a rule above it takes its
 * files, and either way it guards nothing. One that is about files that need not be there says so
 * (`absent`).
 *
 * The SDK is one package of several parts (its `exports`). A part reaches another through that
 * part's entry only, by its specifier (`@daive/sdk/i18n`) or by a relative import of the entry's
 * file: what a plugin sees of a part is what the other parts see of it.
 *
 * A plugin's tests may import what its web side may, plus `react-dom/client` and a DOM (happy-dom)
 * to mount a component: whether a change redraws one tile or nine is seen only on a mounted tree.
 * Its server and shared code gain nothing: the UI stack stays out of its own dependencies there
 * (`isUiPackage`).
 *
 * An allowance may be transitional: it says which file retires it, and once that file exists the
 * allowance is gone and the old import fails. None is today; the mechanism stays for the next move.
 */

import { type Judged, topsJudged } from "./idle.ts"
import { EMPTY_TOPS, PLUGIN_PLACES, pluginFolders, type World } from "./layout.ts"
import {
  escapeRegExp,
  foldersIn,
  importsOf,
  matchesGlob,
  packageOf,
  resolveRelative,
  type Source,
} from "./scan.ts"

export interface Rule {
  readonly name: string
  /** The files the rule is for (glob from the root of the repository). */
  readonly files: string
  /** The modules (not relative) these files may import. */
  readonly allow: ReadonlyArray<RegExp>
  /**
   * Where a relative import may land inside the package (globs from the package folder). Absent:
   * anywhere in the package.
   */
  readonly relative?: ReadonlyArray<string | { readonly glob: string; readonly until: string }>
  /** Where a relative import may land outside the package (globs from the root of the repository). */
  readonly outside?: ReadonlyArray<string>
  /** The package names of the folder's own `package.json` may be imported too. */
  readonly ownDependencies?: boolean
  /** Once this path exists, no file is allowed here at all: the folder is being retired. */
  readonly retiredBy?: string
  /**
   * Why the rule is the rule of no file, when it is about files that need not be there. A rule
   * with no file and no such word fails (`idle.ts`), and so does one that has both: the word goes
   * the day the files come.
   */
  readonly absent?: string
}

/** An import only some files may make, wherever a rule would otherwise allow it. */
export interface Exclusive {
  readonly name: string
  readonly specifier: RegExp
  /** The files that may import it. */
  readonly only: ReadonlyArray<string | { readonly glob: string; readonly until: string }>
  /**
   * The files that may import its types alone (`import type`), which Node erases: they never load
   * it.
   */
  readonly typesOnly?: ReadonlyArray<string>
  /** The files the restriction is about (the others import it as their own rule says). */
  readonly scope: ReadonlyArray<string>
}

const module = (name: string, subpaths = false) =>
  new RegExp(`^${escapeRegExp(name)}${subpaths ? "(?:/.+)?" : ""}$`)

const EFFECT = module("effect", true)
const EFFECT_PACKAGES = /^@effect\/[a-z-]+(?:\/.+)?$/
const PLATFORM_NODE = module("@effect/platform-node", true)
const ATOM_REACT = module("@effect/atom-react")
const REACT = module("react", true)
const REACT_DOM = module("react-dom", true)
const LUCIDE = module("lucide-react")
const NODE = /^node:/
/** What the sandbox reads its seeds' YAML with. */
const YAML = module("yaml")

// The entries of the SDK: the one surface a plugin is written with.
const SDK_CONTRACTS = module("@daive/sdk/contracts")
const SDK_I18N = module("@daive/sdk/i18n")
const SDK_I18N_REACT = module("@daive/sdk/i18n/react")
const SDK_UI = module("@daive/sdk/ui")
const SDK_UI_CONTENT = module("@daive/sdk/ui/content")
const SDK_THEME = module("@daive/sdk/theme.css")
/** The handle a plugin is declared with (`definePlugin`), read by every side of it. */
const SDK_PLUGIN = module("@daive/sdk/plugin")
const SDK_SERVER = module("@daive/sdk/server")
const SDK_WEB = module("@daive/sdk/web")
const SDK_SANDBOX = module("@daive/sdk/sandbox")

/** `defineConfig` and `loadProject`: what a project and a program not written with Effect take. */
const CORE = module("@daive/core")
/** The composition of the core, for `@daive/sandbox` alone (`EXCLUSIVES`). */
const CORE_COMPOSITION = module("@daive/core/composition")
const SANDBOX_TESTING = module("@daive/sandbox/testing")
/** The core's test harness, which `@daive/sandbox/testing` hands the plugins' tests (`EXCLUSIVES`). */
const CORE_TESTING = module("@daive/core/testing")

/** The plugins of the project an interface is built for, as the core's build writes them. */
const WEB_PLUGINS = module("virtual:daive/plugins")
const ANY_PLUGIN = /^@daive\/plugin-[a-z0-9-]+(?:\/.+)?$/
const PLUGIN_SHARED = /^@daive\/plugin-[a-z0-9-]+\/(?:shared|messages)$/
const PLUGIN_SERVER = /^@daive\/plugin-[a-z0-9-]+\/(?:server|shared|messages)$/
const PLUGIN_WEB = /^@daive\/plugin-[a-z0-9-]+\/(?:web|shared|messages)$/
/** What reaches the real Claude Code: one adapter of the server (`EXCLUSIVES`). */
const AGENT_SDK = module("@anthropic-ai/claude-agent-sdk", true)
/** What the Agent SDK takes a tool's parameters as: one file of the server (`EXCLUSIVES`). */
const ZOD = module("zod", true)

/** The test runner: a test file may always import it. */
const TOOLING = [module("vitest", true), module("@effect/vitest")]

/** The file of each entry of the SDK (its `exports`), from the package's folder. */
export const SDK_ENTRIES: Readonly<Record<string, string>> = {
  "./contracts": "src/contracts/index.ts",
  "./i18n": "src/i18n/index.ts",
  "./i18n/react": "src/i18n/react.tsx",
  "./ui": "src/ui/index.ts",
  "./ui/content": "src/ui/content/index.ts",
  "./plugin": "src/plugin/index.ts",
  "./server": "src/server/index.ts",
  "./web": "src/web/index.ts",
  "./sandbox": "src/sandbox/index.ts",
  "./theme.css": "src/ui/theme.css",
}

const entry = (name: string): string => SDK_ENTRIES[name] ?? name

/** A plugin's catalog, at the root of its `src`: read by every side. */
const PLUGIN_SELF = ["src/messages.ts"]

/** A plugin's files, in `plugins/<id>/` or in an example's `plugins/<id>/`. */
const plugin = (glob: string) => `${PLUGIN_PLACES}/${glob}`

/** What a plugin's web side may import. */
const PLUGIN_WEB_SIDE = [
  EFFECT,
  ATOM_REACT,
  REACT,
  LUCIDE,
  SDK_CONTRACTS,
  SDK_I18N,
  SDK_I18N_REACT,
  SDK_UI,
  SDK_UI_CONTENT,
  SDK_PLUGIN,
  SDK_WEB,
  PLUGIN_WEB,
]

/** What a plugin's test mounts a component with: React's DOM root, and a DOM (happy-dom). */
const MOUNT = [module("react-dom/client"), module("happy-dom")]

export const RULES: ReadonlyArray<Rule> = [
  // The SDK, part by part
  {
    name: "sdk/i18n, its React entry",
    files: "packages/sdk/src/i18n/react.tsx",
    allow: [EFFECT, REACT],
    relative: ["src/i18n/**"],
  },
  {
    name: "sdk/i18n, the test of its React entry",
    files: "packages/sdk/src/i18n/react.test.tsx",
    allow: [EFFECT, REACT, REACT_DOM],
    relative: ["src/i18n/**"],
  },
  {
    name: "sdk/i18n",
    files: "packages/sdk/src/i18n/**",
    allow: [EFFECT],
    relative: ["src/i18n/**"],
  },
  {
    name: "sdk/contracts",
    files: "packages/sdk/src/contracts/**",
    allow: [EFFECT, SDK_I18N],
    relative: ["src/contracts/**", entry("./i18n")],
  },
  {
    name: "sdk/ui",
    files: "packages/sdk/src/ui/**",
    allow: [
      REACT,
      REACT_DOM,
      module("radix-ui"),
      LUCIDE,
      module("cmdk"),
      module("clsx"),
      module("react-markdown"),
      module("remark-gfm"),
      module("github-slugger"),
      module("diff"),
      module("@xyflow/react"),
      module("@dagrejs/dagre"),
      module("d3-force"),
      // A sortable list (`data/List.tsx`): the pointer's drag.
      module("@dnd-kit/core"),
      module("@dnd-kit/sortable"),
      module("shiki", true),
      /^@shikijs\/.+$/,
      // The TypeScript editor (`code/`), its entries and workers as Vite reads them.
      /^monaco-editor\/[\w./-]+(?:\?worker)?$/,
      SDK_I18N,
      SDK_I18N_REACT,
    ],
    relative: ["src/ui/**", entry("./i18n"), entry("./i18n/react")],
  },
  {
    // The handle: data and types, which every side of a plugin reads. Nothing of a side.
    name: "sdk/plugin",
    files: "packages/sdk/src/plugin/**",
    allow: [EFFECT, SDK_CONTRACTS, SDK_I18N],
    relative: ["src/plugin/**", entry("./contracts"), entry("./i18n")],
  },
  {
    name: "sdk/server",
    files: "packages/sdk/src/server/**",
    allow: [EFFECT, SDK_CONTRACTS, SDK_I18N, SDK_PLUGIN],
    relative: ["src/server/**", entry("./contracts"), entry("./i18n"), entry("./plugin")],
  },
  {
    // A component of the web drawn by its test (happy-dom): what the web imports, and the DOM's
    // React to mount it.
    name: "sdk/web, the tests of its components",
    files: "packages/sdk/src/web/**/*.test.tsx",
    allow: [
      EFFECT,
      ATOM_REACT,
      REACT,
      REACT_DOM,
      LUCIDE,
      SDK_CONTRACTS,
      SDK_I18N,
      SDK_I18N_REACT,
      SDK_UI,
      SDK_UI_CONTENT,
      SDK_PLUGIN,
    ],
    relative: [
      "src/web/**",
      entry("./plugin"),
      entry("./contracts"),
      entry("./i18n"),
      entry("./i18n/react"),
      entry("./ui"),
      entry("./ui/content"),
    ],
  },
  {
    name: "sdk/web",
    files: "packages/sdk/src/web/**",
    allow: [
      EFFECT,
      ATOM_REACT,
      REACT,
      LUCIDE,
      SDK_CONTRACTS,
      SDK_I18N,
      SDK_I18N_REACT,
      SDK_UI,
      SDK_UI_CONTENT,
      SDK_PLUGIN,
    ],
    relative: [
      "src/web/**",
      entry("./plugin"),
      entry("./contracts"),
      entry("./i18n"),
      entry("./i18n/react"),
      entry("./ui"),
      entry("./ui/content"),
    ],
  },
  {
    name: "sdk/sandbox",
    files: "packages/sdk/src/sandbox/**",
    allow: [EFFECT, SDK_CONTRACTS, SDK_I18N, SDK_SERVER, SDK_PLUGIN],
    relative: [
      "src/sandbox/**",
      entry("./contracts"),
      entry("./i18n"),
      entry("./server"),
      entry("./plugin"),
    ],
  },

  // The core, folder by folder: one package, whose parts meet only where they are meant to.
  {
    // The scripted Claude Code plays the conversations a sandbox entry is written with: it alone
    // of the server reads the SDK's sandbox part. Otherwise a file of the server, as below.
    name: "core/server, the scripted Claude Code",
    files: "packages/core/src/server/sessions/adapters/scripted/**",
    allow: [EFFECT, PLATFORM_NODE, NODE, SDK_CONTRACTS, SDK_I18N, SDK_SERVER, SDK_SANDBOX],
    relative: ["src/server/**", "src/project/index.ts"],
  },
  {
    // The keeper: the process that holds the person's secrets. Node alone, nothing of the server,
    // the SDK nor npm: what it runs is what a reader of this folder sees. A plugin's bridge is
    // loaded by its path (`code.ts`), once the vault is open.
    name: "core/keeper",
    files: "packages/core/src/keeper/**",
    allow: [NODE],
    relative: ["src/keeper/**"],
  },
  {
    // Started as a process (`main.ts`) or reached by `@daive/core/composition`: it imports none
    // of the web shell, nor the command, nor the build.
    name: "core/server",
    files: "packages/core/src/server/**",
    // The Agent SDK and zod are each the import of one file (`EXCLUSIVES`).
    allow: [
      EFFECT,
      PLATFORM_NODE,
      NODE,
      SDK_CONTRACTS,
      SDK_I18N,
      SDK_PLUGIN,
      SDK_SERVER,
      AGENT_SDK,
      ZOD,
    ],
    // The keeper's index: what the server says to its process, and the one a test runs in place.
    relative: ["src/server/**", "src/project/index.ts", "src/keeper/index.ts"],
  },
  {
    // The shell: the server's code is another process, reached by RPC; the project's plugins come
    // from the build (`virtual:daive/plugins`, web-layers.rules.ts).
    name: "core/web",
    files: "packages/core/src/web/**",
    allow: [
      EFFECT,
      ATOM_REACT,
      REACT,
      REACT_DOM,
      LUCIDE,
      SDK_CONTRACTS,
      SDK_I18N,
      SDK_I18N_REACT,
      SDK_UI,
      SDK_UI_CONTENT,
      SDK_THEME,
      SDK_WEB,
      WEB_PLUGINS,
    ],
    relative: ["src/web/**"],
  },
  {
    // The reader of a project: what the server, the build and the command share.
    name: "core/project",
    files: "packages/core/src/project/**",
    // `questions.ts` reads what the plugins ask in their own words.
    allow: [EFFECT, NODE, SDK_CONTRACTS, SDK_I18N],
    relative: ["src/project/**"],
  },
  {
    // The web build: Vite and its two plugins. It finds the shell as a folder, never imports it.
    name: "core/vite",
    files: "packages/core/src/vite/**",
    allow: [
      EFFECT,
      NODE,
      module("vite"),
      module("@vitejs/plugin-react"),
      module("@tailwindcss/vite"),
    ],
    relative: ["src/vite/**", "src/project/index.ts"],
  },
  {
    // The `daive` command: it starts the server as a process (its entry is a path, `ENTRIES`),
    // and imports nothing of it (real-entry.rules.ts).
    name: "core/cli",
    files: "packages/core/src/cli/**",
    allow: [NODE],
    relative: [
      "src/cli/**",
      "src/vite/index.ts",
      "src/project/index.ts",
      "src/loadProject.ts",
      "src/keeper/index.ts",
    ],
  },
  {
    // The test harness (`@daive/core/testing`): the real app wired over a home of a test's own,
    // reaching the server as a composition root does.
    name: "core/testing",
    files: "packages/core/src/testing/**",
    allow: [EFFECT, EFFECT_PACKAGES, NODE, SDK_CONTRACTS, SDK_I18N, SDK_SERVER, SDK_SANDBOX],
    relative: [
      "src/testing/**",
      "src/server/*/index.ts",
      "src/server/*/adapters/**",
      "src/server/composition.ts",
      "src/project/index.ts",
    ],
  },
  {
    // `@daive/core`: what a project is written with (`defineConfig`, `loadProject`).
    name: "core, its root entry",
    files: "packages/core/src/*.ts",
    allow: [EFFECT, PLATFORM_NODE, NODE],
    relative: ["src/*.ts", "src/project/index.ts"],
  },
  {
    name: "core, its tests and their fixtures",
    files: "packages/core/test/**",
    allow: [
      EFFECT,
      EFFECT_PACKAGES,
      NODE,
      SDK_CONTRACTS,
      SDK_I18N,
      SDK_PLUGIN,
      SDK_SERVER,
      SDK_SANDBOX,
      ANY_PLUGIN,
    ],
  },

  // The sandbox
  {
    // Its Devtools: a lazy chunk of the web shell, built only into a sandbox's interface. Written
    // as a plugin's web side is, against the SDK alone: never the server's code, nor the core's.
    name: "sandbox, its Devtools",
    files: "packages/sandbox/src/web/**",
    allow: [
      EFFECT,
      ATOM_REACT,
      REACT,
      LUCIDE,
      SDK_CONTRACTS,
      SDK_I18N,
      SDK_I18N_REACT,
      SDK_UI,
      SDK_WEB,
    ],
    relative: ["src/web/**"],
  },
  {
    // The proof of a remote plugin (`remoteConformance`): a vitest `describe` of its cases, which
    // the plugin's tests call; the sandbox's other files never load the test runner.
    name: "sandbox, the proof of a remote plugin",
    files: "packages/sandbox/src/testing/conformance.ts",
    allow: [
      EFFECT,
      PLATFORM_NODE,
      module("@effect/vitest"),
      CORE_TESTING,
      SDK_CONTRACTS,
      SDK_PLUGIN,
    ],
    relative: ["src/testing/**"],
  },
  {
    // A temporary home, ports of its own: the core reached through its composition alone.
    name: "sandbox",
    files: "packages/sandbox/src/**",
    allow: [
      EFFECT,
      PLATFORM_NODE,
      NODE,
      CORE,
      CORE_COMPOSITION,
      CORE_TESTING,
      SDK_CONTRACTS,
      SDK_I18N,
      SDK_PLUGIN,
      SDK_SERVER,
      SDK_SANDBOX,
      YAML,
    ],
    relative: ["src/**"],
  },
  {
    // Its tests, and the project of plugins they run (`test/fixtures`).
    name: "sandbox, its tests",
    files: "packages/sandbox/test/**",
    allow: [
      EFFECT,
      EFFECT_PACKAGES,
      NODE,
      CORE_COMPOSITION,
      SDK_CONTRACTS,
      SDK_I18N,
      SDK_PLUGIN,
      SDK_SERVER,
      SDK_SANDBOX,
    ],
  },

  // Plugins
  {
    // `src/messages.ts`, at the root of src: its catalog, read by every side.
    name: "plugin, its messages",
    files: plugin("src/messages.ts"),
    allow: [SDK_I18N],
    relative: [],
  },
  {
    name: "plugin, shared",
    files: plugin("src/shared/**"),
    allow: [EFFECT, SDK_CONTRACTS, SDK_I18N, SDK_PLUGIN, PLUGIN_SHARED],
    relative: ["src/shared/**", ...PLUGIN_SELF],
  },
  {
    // Any other file at the root of src (`messages.ts` is the rule above's): shared declarations.
    name: "plugin, another file at the root of src",
    files: plugin("src/*.ts"),
    allow: [EFFECT, SDK_CONTRACTS, SDK_I18N, SDK_PLUGIN, PLUGIN_SHARED],
    relative: ["src/shared/**", "src/*.ts"],
    absent: "no plugin keeps a file at the root of its src but messages.ts",
  },
  {
    name: "plugin, server",
    files: plugin("src/server/**"),
    allow: [EFFECT, NODE, SDK_CONTRACTS, SDK_I18N, SDK_PLUGIN, SDK_SERVER, PLUGIN_SERVER],
    relative: ["src/server/**", "src/shared/**", "src/*.ts"],
    ownDependencies: true,
  },
  {
    // Its runtime: code that never runs in the server: a process the plugin starts, or a program it
    // hands to another (a person's script, an editor's extension host). Node alone and its own
    // folder: no Effect, no SDK, nothing of the server. No other side imports it (their rules keep
    // it out): the server names its file by its URL.
    name: "plugin, runtime",
    files: plugin("src/runtime/**"),
    allow: [NODE],
    relative: ["src/runtime/**"],
  },
  {
    // Its sandbox entry (`./sandbox`): a world, cues and scripted conversations, which only the
    // sandbox loads. Written against the SDK's sandbox part, never the core nor the sandbox itself.
    name: "plugin, sandbox",
    files: plugin("src/sandbox/**"),
    allow: [EFFECT, NODE, SDK_CONTRACTS, SDK_I18N, SDK_PLUGIN, SDK_SANDBOX, PLUGIN_SHARED],
    relative: ["src/sandbox/**", "src/shared/**", ...PLUGIN_SELF],
  },
  {
    // A component of its web side drawn by its test (happy-dom): what the web imports, and what
    // mounts it.
    name: "plugin, the tests of its web side",
    files: plugin("src/web/**/*.test.tsx"),
    allow: [...PLUGIN_WEB_SIDE, ...MOUNT],
    relative: ["src/web/**", "src/shared/**", "src/*.ts"],
    absent: "no plugin keeps a component test beside its web code: they live in its test/",
  },
  {
    name: "plugin, web",
    files: plugin("src/web/**"),
    allow: PLUGIN_WEB_SIDE,
    relative: ["src/web/**", "src/shared/**", "src/*.ts"],
  },
  {
    // The real app on a temporary home (`TestApp`), never the core itself; and the components of
    // its web side, mounted as the web imports them (happy-dom).
    name: "plugin, tests",
    files: plugin("test/**"),
    allow: [
      ...PLUGIN_WEB_SIDE,
      ...MOUNT,
      EFFECT_PACKAGES,
      NODE,
      SDK_SERVER,
      SANDBOX_TESTING,
      PLUGIN_SERVER,
    ],
    ownDependencies: true,
  },

  // The project's site
  {
    // Pages for people, built by Astro: it imports nothing of the workspace, and nothing imports it.
    name: "the site",
    files: "website/src/**",
    allow: [module("astro", true), /^@astrojs\/[a-z-]+(?:\/.+)?$/, /^astro:[a-z-]+$/],
    relative: ["src/**"],
  },

  // Projects
  {
    // A config is data, read by the server, by the web build and by tests: it lists its plugins by
    // name and imports none of them, nor anything of its own. It takes `defineConfig` from the
    // core.
    name: "project, its config",
    files: "examples/*/daive.config.ts",
    allow: [CORE],
    relative: [],
  },
]

/** Modules only some files may import, whatever their rule says. */
export const EXCLUSIVES: ReadonlyArray<Exclusive> = [
  {
    // The Agent SDK ships its own `claude`: whoever imports it can start the real Claude Code. One
    // adapter does, which dies outside production and which one file composes, for the real entry
    // alone (real-entry.rules.ts). What it says to the SDK and reads of it is translated in a file
    // of its own, which takes the SDK's types alone; a test reads that file, and imports none of
    // the SDK itself: no test rule allows it.
    name: "the Agent SDK reaches Claude Code in one adapter",
    specifier: AGENT_SDK,
    only: ["packages/core/src/server/sessions/adapters/ClaudeCodeSdk.ts"],
    typesOnly: ["packages/core/src/server/sessions/adapters/sdkTranslation.ts"],
    scope: ["packages/**", plugin("**"), "examples/*/daive.config.ts"],
  },
  {
    // What the Agent SDK takes a tool's parameters as. In a file of its own, so that reading it
    // never loads the adapter of the real Claude Code.
    name: "zod shapes the parameters of a tool for the Agent SDK, in one file",
    specifier: ZOD,
    only: ["packages/core/src/server/sessions/adapters/zodShape.ts"],
    scope: ["packages/**", plugin("**"), "examples/*/daive.config.ts"],
  },
  {
    // The store's cache: one adapter opens SQLite, so that the rest of the core and every plugin
    // read and write through the store's services, never the file.
    name: "node:sqlite is the store's cache, in one file",
    specifier: /^node:sqlite$/,
    only: ["packages/core/src/server/store/adapters/NodeSqlite.ts"],
    scope: ["packages/**", plugin("**"), "examples/*/daive.config.ts"],
  },
  {
    // The composition of the core is what a sandbox is built with: no plugin, no project and no
    // other package composes the core. Nor the sandbox's Devtools, which run in a browser.
    name: "@daive/core/composition is for @daive/sandbox alone",
    specifier: /^@daive\/core\/composition(?:\/.+)?$/,
    only: [
      "packages/sandbox/src/*.ts",
      "packages/sandbox/src/server/**",
      "packages/sandbox/src/testing/**",
      "packages/sandbox/test/**",
    ],
    scope: ["packages/**", plugin("**"), "examples/*/daive.config.ts"],
  },
  {
    // A plugin's tests take the harness from the sandbox (`@daive/sandbox/testing`), which hands
    // on the core's: nothing else reaches it by its name.
    name: "@daive/core/testing is handed on by @daive/sandbox/testing alone",
    specifier: /^@daive\/core\/testing(?:\/.+)?$/,
    only: ["packages/sandbox/src/testing/**"],
    scope: ["packages/**", plugin("**"), "examples/*/daive.config.ts"],
  },
]

/** A file that does not obey a rule, in a sentence. */
export interface Violation {
  readonly path: string
  readonly line: number
  readonly message: string
}

const TEST_FILE = /(?:\.test\.tsx?|(?:^|\/)test\/)/
const EXPLICIT_EXTENSION = /\.(?:ts|tsx|mts|cts|css|json|js|mjs|svg)$/

const active = <A extends { readonly until: string }>(world: World, item: A) =>
  !world.exists(item.until)

const allows = (allow: ReadonlyArray<RegExp>, specifier: string): boolean =>
  allow.some((item) => item.test(specifier))

/** The rule of a file: the first whose glob matches. */
export const ruleOf = (path: string, rules: ReadonlyArray<Rule>): Rule | undefined =>
  rules.find((rule) => matchesGlob(path, rule.files))

/** The packages whose name in a `package.json` permits no import: their entries are the rules'. */
const SURFACED = /^@daive\/(?:sdk|core|sandbox)$/

/** What a plugin's server side must not take from its own `package.json`: the UI stack. */
const isUiPackage = (name: string) =>
  ["react", "react-dom", "@effect/atom-react", "lucide-react"].includes(name)

/** The id of the plugin a path is of (its folder's name), if it is a plugin's. */
const pluginIdOf = (path: string): string | undefined =>
  /^(?:plugins|examples\/[^/]+\/plugins)\/([^/]+)\//.exec(path)?.[1]

/** What a set of sources break of the rules. */
export const importViolations = (
  sources: ReadonlyArray<Source>,
  world: World,
  rules: ReadonlyArray<Rule> = RULES,
  exclusives: ReadonlyArray<Exclusive> = EXCLUSIVES,
): ReadonlyArray<Violation> =>
  sources.flatMap((source) => {
    const path = source.path
    const found: Violation[] = []
    const fail = (line: number, message: string) => found.push({ path, line, message })
    const rule = ruleOf(path, rules)
    if (rule === undefined) {
      fail(1, "no rule covers this file: add one to RULES in test/architecture/imports.rules.ts")
      return found
    }
    if (rule.retiredBy !== undefined && world.exists(rule.retiredBy)) {
      fail(1, `${rule.name} is retired (${rule.retiredBy} exists): move this file where it belongs`)
      return found
    }

    const folder = packageOf(path) ?? ""
    const own =
      rule.ownDependencies === true ? world.packageDependencies(folder) : new Set<string>()
    const pluginId = pluginIdOf(path)
    const isTest = TEST_FILE.test(path)

    for (const ref of importsOf(source.text)) {
      const { specifier } = ref
      if (ref.kind === "glob") continue

      if (specifier.startsWith(".")) {
        const target = resolveRelative(path, specifier)
        if (!EXPLICIT_EXTENSION.test(specifier)) {
          fail(ref.line, `${specifier}: a relative import names its file with its extension`)
        }
        if (packageOf(target) !== folder) {
          if (!(rule.outside ?? []).some((glob) => matchesGlob(target, glob))) {
            fail(ref.line, `${specifier} leaves the package ${folder}`)
          }
        } else if (rule.relative !== undefined) {
          const inside = target.slice(folder.length + 1)
          const permitted = rule.relative.some((where) =>
            typeof where === "string"
              ? matchesGlob(inside, where)
              : matchesGlob(inside, where.glob) && active(world, where),
          )
          if (!permitted) {
            fail(ref.line, `${rule.name} may not import ${inside} (${specifier})`)
          }
        }
        continue
      }

      const exclusive = exclusives.find(
        (item) =>
          item.specifier.test(specifier) &&
          !isTest &&
          item.scope.some((glob) => matchesGlob(path, glob)),
      )
      if (exclusive !== undefined) {
        const permitted =
          exclusive.only.some((only) =>
            typeof only === "string"
              ? matchesGlob(path, only)
              : matchesGlob(path, only.glob) && active(world, only),
          ) ||
          (ref.kind === "type" &&
            (exclusive.typesOnly ?? []).some((glob) => matchesGlob(path, glob)))
        if (!permitted) fail(ref.line, `${specifier}: ${exclusive.name}`)
        continue
      }

      const other = /^@daive\/plugin-([a-z0-9-]+)/.exec(specifier)?.[1]
      if (other !== undefined && pluginId !== undefined && other !== pluginId) {
        if (!world.pluginDependencies(pluginId).includes(other)) {
          fail(ref.line, `${specifier}: plugin ${other} is not in the dependencies of ${pluginId}`)
          continue
        }
      }

      const name = specifier.startsWith("@")
        ? specifier.split("/").slice(0, 2).join("/")
        : (specifier.split("/")[0] ?? specifier)
      const ownImport = own.has(name) && !SURFACED.test(name) && !isUiPackage(name)
      const tooling = isTest && TOOLING.some((item) => item.test(specifier))
      if (!allows(rule.allow, specifier) && !ownImport && !tooling) {
        fail(ref.line, `${rule.name} may not import ${specifier}`)
      }
    }
    return found
  })

/**
 * What each rule and each exclusive judged of the sources (`idle.ts`).
 *
 * A rule's files are those it is the rule of, not those its glob matches: a rule shadowed by one
 * above it judges nothing. It is absent by its own row's word only: `absent`, or `retiredBy` once
 * the path it names exists.
 *
 * An exclusive judges the code of each folder of its scope (a test may import what it wants), and
 * names the files that may import: a home that is gone would leave it forbidding everywhere, over
 * a place nobody keeps. A transitional home is not counted, it is gone on purpose once its `until`
 * exists.
 */
export const importsJudged = (
  sources: ReadonlyArray<Source>,
  world: World,
  rules: ReadonlyArray<Rule> = RULES,
  exclusives: ReadonlyArray<Exclusive> = EXCLUSIVES,
): ReadonlyArray<Judged> => {
  const ruled = new Map<Rule, number>()
  for (const source of sources) {
    const rule = ruleOf(source.path, rules)
    if (rule !== undefined) ruled.set(rule, (ruled.get(rule) ?? 0) + 1)
  }
  const code = sources.filter((source) => !TEST_FILE.test(source.path))
  const matching = (among: ReadonlyArray<Source>, glob: string) =>
    among.filter((source) => matchesGlob(source.path, glob)).length
  return [
    ...rules.map((rule) => {
      const retired = rule.retiredBy !== undefined && world.exists(rule.retiredBy)
      const absent = rule.absent ?? (retired ? `retired by ${rule.retiredBy}` : undefined)
      return {
        rule: `the import rule "${rule.name}" (${rule.files})`,
        count: ruled.get(rule) ?? 0,
        ...(absent === undefined ? {} : { absent }),
      }
    }),
    ...exclusives.flatMap((exclusive) => [
      ...exclusive.scope.map((glob) => ({
        rule: `the exclusive import "${exclusive.name}", over ${glob}`,
        count: matching(code, glob),
      })),
      ...exclusive.only.flatMap((only) =>
        typeof only === "string"
          ? [
              {
                rule: `the exclusive import "${exclusive.name}", kept for ${only}`,
                count: matching(sources, only),
              },
            ]
          : [],
      ),
      ...(exclusive.typesOnly ?? []).map((glob) => ({
        rule: `the exclusive import "${exclusive.name}", its types kept for ${glob}`,
        count: matching(sources, glob),
      })),
    ]),
  ]
}

/**
 * The folders that hold the sources the rules judge: every package's and every plugin's, whether
 * it has each or not. What fails a folder that moved is its rule, left with no file
 * (`importsJudged`); what fails a top the workspace gains and this list does not read is
 * `importTopsJudged`.
 *
 * Of a project (`examples/<name>`), its config and its plugins: what else a project holds is data.
 * Of the site, its sources.
 */
export const scannedFolders = (): ReadonlyArray<string> => [
  ...foldersIn("packages").flatMap((name) =>
    ["src", "test"].map((folder) => `packages/${name}/${folder}`),
  ),
  ...pluginFolders().flatMap((folder) => ["src", "test"].map((part) => `${folder}/${part}`)),
  ...foldersIn("examples").map((name) => `examples/${name}/daive.config.ts`),
  "website/src",
]

/**
 * What the list above reads of each top of the workspace (`idle.ts`): no top is left out, every
 * package's sources import by a rule of the table. A top that holds no folder yet (`EMPTY_TOPS`)
 * is read the day one comes, and its mark fails then.
 */
export const importTopsJudged = (
  tops: ReadonlyArray<string>,
  folders: ReadonlyArray<string> = scannedFolders(),
  left: Readonly<Record<string, string>> = EMPTY_TOPS,
): ReadonlyArray<Judged> => topsJudged("who may import whom", tops, folders, left)

export const show = (violations: ReadonlyArray<Violation>) =>
  violations.map((v) => `${v.path}:${v.line}: ${v.message}`)
