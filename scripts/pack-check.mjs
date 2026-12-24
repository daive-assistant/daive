import { spawn, spawnSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { connect } from "node:net"
import { tmpdir } from "node:os"
import { basename, dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

/**
 * Checks the packages as they are published: each one is packed as a release would pack it (its
 * `prepack` builds it, pnpm writes the manifest a registry would get), and the archive is read.
 *
 *   node scripts/pack-check.mjs            the checks below, then the proof that they install
 *   node scripts/pack-check.mjs --static   the checks below only
 *   node scripts/pack-check.mjs --keep     what it made is left where it says
 *   node scripts/pack-check.mjs --archives <folder>
 *                                          once all is proven, the archives are copied there, for
 *                                          `scripts/release.mjs` to publish those very files
 *
 * What is published is every package of the workspace that is not `private` (the architecture
 * rule `manifests.rules.ts` names them). For each archive:
 * - its manifest holds no `workspace:` nor `catalog:` left, which only this workspace understands;
 * - every target of `exports` and `bin` is in the archive, none is TypeScript (Node refuses to
 *   strip types under `node_modules`), and each JavaScript one has its declarations beside it;
 * - no test was packed;
 * - no compiler config was packed (`tsconfig*.json` names files of this checkout);
 * - nothing of a `node_modules` was packed (a tool's cache left in the sources);
 * - every file or folder a module reads beside itself (`new URL("…", import.meta.url)`) is in the
 *   archive, but those `OUTSIDE` names, with why;
 * - the files a package is read by besides its modules (`REQUIRED_FILES`, the core's web shell,
 *   published as its sources) are in the archive;
 * - a plugin's manifest and every folder a plugin is read from by name (`PLUGIN_FOLDERS`) that
 *   its sources have are in the archive.
 *
 * The proof (`prove`): a project written outside this workspace, which depends on the core, the
 * sandbox and every published plugin by their archives, every other package held at the version
 * they have in this checkout. It is installed with no registry asked for a package of Daive's
 * (`install`), typechecked, built by its own `daive` command (the core's shell compiled from its
 * sources, with the SDK's built classes), and run as a sandbox by that command (a home and ports of
 * its own, the scripted Claude Code, never the real one): every plugin it lists must be active, every store a plugin declares must be
 * held by the installed core (`node:sqlite` loaded from an installed archive), its catalog must
 * name the kinds the plugins register (`catalogExpected`), what a plugin's seed writes as the
 * person's must be under the sandbox's home and never in the project (`authoredProblems`), each
 * seeded action of `LAUNCHED_BY_PROOF` must launch as I would launch it and end `succeeded` with
 * its outputs (`launchProblems`), each call of `CALLED_BY_PROOF` must answer, and what it built must hold the plugins' web sides and their
 * classes. The sandbox is stopped by its pid, and its ports are free again.
 *
 * The second proof (`proveGuide`): a person writes a plugin in a project of their own. The project
 * is the one of the guide's first page (`GUIDE`), file by file as written there, with the packages
 * its `package.json` lists and no other but the published plugins, installed from the archives.
 * The plugin, the project, the core, the sandbox and the published plugins must hold one copy of
 * what they share (`SHARED`), and the packages must ask for it at one version; the plugin
 * typechecks with the project's own `tsc`, a test of it (`GUIDE_TEST`) passes with the project's
 * own `vitest`, its web side is in the built interface (nobody opens its page), and its call
 * answers in the running sandbox. A failure says which of these broke.
 *
 * Everything is made in the system's temporary folder (`TMPDIR`); nothing is sent to a registry.
 */

const ROOT = fileURLToPath(new URL("..", import.meta.url))

/** The folders a plugin is read from by name, beside its code: its documentation, its skills. */
const PLUGIN_FOLDERS = ["docs", "claude"]
const PLUGIN_MANIFEST = "daive-plugin.json"

/**
 * What a published module reads outside its package, on purpose: by package, file, then path,
 * with why. Nothing yet.
 */
const OUTSIDE = {}

/**
 * The files an installed package must hold besides what its manifest names, by package: the core's
 * web shell is published as its sources, which `daive build` hands to Vite as its root; its keeper is
 * a process the command starts by its path.
 */
const REQUIRED_FILES = {
  "@daive/core": [
    "src/web/index.html",
    "src/web/index.css",
    "src/web/main.tsx",
    "dist/keeper/main.js",
  ],
  // The runtime a script's process loads by its path, found from the runner's own file (no
  // export names it): `daive:core`, what the functions of a `daive:<plugin>` call, and what both
  // import. Beside them, the declarations of the first two, which its editors read.
  "@daive/plugin-scripts": [
    "dist/runtime/core.js",
    "dist/runtime/core.d.ts",
    "dist/runtime/functions.js",
    "dist/runtime/functions.d.ts",
    "dist/runtime/index.js",
    "dist/runtime/words.js",
  ],
  // The fake agent-browser its sandbox runs, found from the entry's own file.
  "@daive/plugin-browser": ["dist/runtime/fakes/agent-browser.js"],
  // The skill it gives the sessions: a Claude Code plugin, whose manifest is in a hidden folder.
  "@daive/plugin-knowledge": [
    "claude/.claude-plugin/plugin.json",
    "claude/skills/knowledge/SKILL.md",
  ],
  // The Daive extension the plugin writes for VS Code from its runtime's modules, read by their
  // URL (no export names them), and the fake programs its sandbox finds as its `clis`.
  "@daive/plugin-vscode": [
    ...["main", "api", "wire", "client", "marks", "why", "follow", "problems"].map(
      (name) => `dist/runtime/${name}.js`,
    ),
    "dist/runtime/fakes/code.js",
    "dist/runtime/fakes/code-server.js",
    "dist/runtime/fakes/extensionHost.js",
  ],
  // The compiler of the views, a process of its own, and the library it bundles in each of them.
  "@daive/plugin-templates": [
    ...["compile", "imports", "classes"].map((name) => `dist/runtime/${name}.js`),
    ...["index", "components", "mount", "show"].map((name) => `dist/web/library/${name}.js`),
  ],
}

/**
 * The target kinds a published plugin registers in the catalog, by package, which its manifest does
 * not list (its action kinds are its manifest's `actionKinds`): the installed sandbox's catalog
 * must name them.
 */
const TARGET_KINDS = {
  "@daive/plugin-github": ["github.pull_request", "github.issue"],
  "@daive/plugin-gitlab": ["gitlab.merge_request"],
  "@daive/plugin-linear": ["linear.issue"],
  "@daive/plugin-notion": ["notion.page"],
  "@daive/plugin-slack": ["slack.channel", "slack.thread"],
  "@daive/plugin-stores": ["stores.contacts"],
}

/**
 * The published plugins whose sandbox seed `ready` writes as the person would have, by package,
 * with what: the proof looks for it under the sandbox's home.
 */
const AUTHORED_BY_SEED = {
  "@daive/plugin-agents": "its seed ready writes the template agents as mine",
  "@daive/plugin-knowledge": "its seed ready writes an ontology as mine",
  "@daive/plugin-loops": "its seed ready writes a kept loop as mine",
  "@daive/plugin-mcp-tools": "its seed ready writes three tools as mine",
  "@daive/plugin-pages": "its seed ready writes three pages as mine",
  "@daive/plugin-schedules": "its seed ready writes its schedules as mine",
  "@daive/plugin-scripts": "its seed ready writes its scripts as mine, each in its folder",
  "@daive/plugin-stores": "its seed ready writes three stores as mine",
  "@daive/plugin-templates": "its seed ready writes its templates as mine, each in its folder",
  "@daive/plugin-workflows": "its seed ready writes two workflows as mine",
}

/**
 * The action a published plugin's seed `ready` writes that the installed sandbox launches as I
 * would, by package, with what it proves: the run must end `succeeded`, with its outputs. One that
 * needs no Claude Code, not even the scripted one.
 */
const LAUNCHED_BY_PROOF = {
  "@daive/plugin-scripts": {
    action: "script:list-targets",
    proves:
      "Node strips the types of a script under the home, daive:core resolves to the installed dist/runtime/core.js, and its socket answers",
  },
}

/**
 * What a published plugin's own page asks it, by package, once its seed `ready` is there: the RPC,
 * its payload, what is wrong with the answer (`null` when nothing is), and what it proves.
 */
const CALLED_BY_PROOF = {
  "@daive/plugin-templates": {
    module: "dist/shared/index.js",
    group: "TemplatesRpcs",
    rpc: "CompileTemplate",
    payload: { name: "review-report" },
    wrong: (answer) =>
      answer?._tag === "Compiled" && answer.code.js !== "" && answer.code.css !== ""
        ? null
        : JSON.stringify(answer?.problems ?? answer),
    proves:
      "its compiler starts from the installed dist/runtime/compile.js and finds the bundler, Tailwind, React and its library",
  },
}

/** The guide's first page: a project with a plugin of its own, whose files the second proof writes. */
const GUIDE = "website/src/content/docs/docs/guides/start.mdx"

/** The plugin that page writes: its folder, its id, and the call its page makes. */
const GUIDE_PLUGIN = {
  id: "tracker",
  folder: "./plugins/tracker",
  call: ["plugins/tracker/src/shared/rpcs.ts", "TrackerRpcs", "ListIssues"],
}

/**
 * A test of that plugin, written as the guide's page on tests writes them: that page tests a later
 * state of the plugin, so this one is the proof's own.
 */
const GUIDE_TEST = {
  file: "plugins/tracker/test/tracker.test.ts",
  text: `import { fileURLToPath } from "node:url"
import { pluginClient, TestApp } from "@daive/sandbox/testing"
import { assert, layer } from "@effect/vitest"
import { Effect } from "effect"
import { TrackerPlugin } from "../src/shared/plugin.ts"

const PROJECT = fileURLToPath(new URL("../../..", import.meta.url))

layer(TestApp({ project: PROJECT }), { excludeTestServices: true })("the tracker", (it) => {
  it.effect("answers with its issues", () =>
    Effect.gen(function* () {
      const client = yield* pluginClient(TrackerPlugin)
      const issues = yield* client.ListIssues()
      assert.isNotEmpty(issues)
    }),
  )
})
`,
}

/** What a plugin shares with Daive: one copy of each in a project. */
const SHARED = ["@daive/sdk", "effect", "react", "react-dom", "@effect/atom-react", "lucide-react"]

/** Where the published packages are: the libraries and the plugins of the repository's own. */
const TOPS = ["packages", "plugins"]

/** The published packages: `{ folder, json }`, sorted by folder. */
export const published = () =>
  TOPS.filter((top) => existsSync(join(ROOT, top)))
    .flatMap((top) =>
      readdirSync(join(ROOT, top), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(top, entry.name)),
    )
    .filter((folder) => existsSync(join(ROOT, folder, "package.json")))
    .map((folder) => ({
      folder,
      json: JSON.parse(readFileSync(join(ROOT, folder, "package.json"), "utf8")),
    }))
    .filter(({ json }) => json.private !== true)
    .sort((a, b) => a.folder.localeCompare(b.folder))

/** The environment of what this script starts: nothing of a Daive that runs here decides for it. */
export const environment = () =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("DAIVE_")))

const run = (command, args, cwd) => {
  const done = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: environment(),
    // What `pnpm ls` answers is near Node's own limit, past which the command is killed.
    maxBuffer: 64 * 1024 * 1024,
  })
  if (done.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed in ${cwd}:\n${done.stdout ?? ""}${done.stderr ?? ""}`,
    )
  }
  return done.stdout
}

/** Packs `folder` into `to` and unpacks it there: the archive, and the folder of what it holds. */
export const pack = (folder, to) => {
  const before = new Set(readdirSync(to))
  run("pnpm", ["pack", "--pack-destination", to], join(ROOT, folder))
  const [archive] = readdirSync(to).filter((name) => name.endsWith(".tgz") && !before.has(name))
  if (archive === undefined) throw new Error(`pnpm pack wrote no archive for ${folder}`)
  const unpacked = join(to, archive.replace(/\.tgz$/, ""))
  run("mkdir", ["-p", unpacked], to)
  run("tar", ["-xzf", join(to, archive), "-C", unpacked], to)
  return { archive: join(to, archive), root: join(unpacked, "package") }
}

const filesOf = (root) =>
  readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))

/** Every string a map of targets holds, whatever its conditions. */
const targetsOf = (value) =>
  typeof value === "string"
    ? [value]
    : value !== null && typeof value === "object"
      ? Object.values(value).flatMap(targetsOf)
      : []

const READS_BESIDE = /new\s+URL\(\s*(["'`])([^"'`$]+)\1\s*,\s*import\.meta\.url\s*\)/g

/** What is wrong with the archive of `folder`, unpacked at `root`: one line each. */
export const problemsOf = (folder, root) => {
  const problems = []
  const text = readFileSync(join(root, "package.json"), "utf8")
  const json = JSON.parse(text)
  const files = filesOf(root)
  const holds = (path) => existsSync(join(root, path))

  for (const protocol of ["workspace:", "catalog:"]) {
    if (text.includes(`"${protocol}`)) problems.push(`its manifest still says ${protocol}`)
  }
  for (const key of ["exports", "bin"]) {
    for (const target of targetsOf(json[key])) {
      if (!holds(target)) problems.push(`${key}: ${target} is not in the archive`)
      else if (/\.[cm]?tsx?$/.test(target) && !/\.d\.[cm]?ts$/.test(target)) {
        problems.push(`${key}: ${target} is TypeScript, which Node does not run once installed`)
      } else if (key === "exports" && target.endsWith(".js")) {
        const types = target.replace(/\.js$/, ".d.ts")
        if (!holds(types)) problems.push(`exports: ${target} has no declarations (${types})`)
      }
    }
  }
  for (const file of files) {
    if (/\.test\.[^./]+$/.test(file) || /(^|\/)__snapshots__\//.test(file)) {
      problems.push(`${file} is a test`)
    }
    if (/(^|\/)tsconfig(\.[^/]+)?\.json$/.test(file)) {
      problems.push(`${file} is a compiler config, which names files of the checkout`)
    }
    if (/(^|\/)node_modules\//.test(file)) {
      problems.push(`${file} is in a node_modules, which is not the package's`)
    }
  }
  for (const file of REQUIRED_FILES[json.name] ?? []) {
    if (!holds(file)) problems.push(`${file} is not in the archive`)
  }
  for (const file of files.filter((name) => /\.[cm]?js$/.test(name))) {
    for (const [, , path] of readFileSync(join(root, file), "utf8").matchAll(READS_BESIDE)) {
      if (OUTSIDE[json.name]?.[file]?.[path] !== undefined) continue
      const read = resolve(root, dirname(file), path)
      if (read !== root && !read.startsWith(`${root}${sep}`)) {
        problems.push(`${file} reads ${path}, outside its package`)
      } else if (!existsSync(read)) {
        problems.push(`${file} reads ${path}, which is not in the archive`)
      }
    }
  }
  const source = join(ROOT, folder)
  if (existsSync(join(source, PLUGIN_MANIFEST))) {
    if (!holds(PLUGIN_MANIFEST)) problems.push(`${PLUGIN_MANIFEST} is not in the archive`)
    for (const name of PLUGIN_FOLDERS) {
      const there = join(source, name)
      if (existsSync(there) && statSync(there).isDirectory() && !holds(name)) {
        problems.push(`${name}/, which the plugin is read from, is not in the archive`)
      }
    }
  }
  return { name: json.name, version: json.version, count: files.length, problems }
}

/**
 * The overrides that give an installed project the versions the published packages have here, from
 * what `pnpm ls --json` answers for them: a package that has one version among them by its name,
 * one that has several by each package that needs it (`"ws@8.1.0>ms"`). With one left to float,
 * the install would ask for the latest version that suits, which a store that never had it lacks.
 */
export const overridesOf = (listed) => {
  const versions = new Map()
  const needs = new Map()
  const walk = (parent, node) => {
    for (const group of ["dependencies", "devDependencies", "optionalDependencies"]) {
      for (const [name, one] of Object.entries(node[group] ?? {})) {
        // A package of this workspace: its archive is installed, whatever this says.
        const linked = one.version.startsWith("link:")
        if (!linked) {
          versions.set(name, (versions.get(name) ?? new Set()).add(one.version))
          if (parent !== null) needs.set(`${parent}>${name}`, { name, version: one.version })
        }
        walk(linked ? null : `${name}@${one.version}`, one)
      }
    }
  }
  for (const one of listed) walk(null, one)
  return new Map([
    ...[...versions].filter(([, all]) => all.size === 1).map(([name, [one]]) => [name, one]),
    ...[...needs]
      .filter(([, { name }]) => versions.get(name).size > 1)
      .map(([need, { version }]) => [need, version]),
  ])
}

/** `overridesOf` the published packages, as this checkout has them installed. */
const lockedVersions = () =>
  overridesOf(
    JSON.parse(
      run(
        "pnpm",
        [
          // The root too: a project has its `tsc` and its `vitest`.
          ...[".", ...published().map(({ folder }) => `./${folder}`)].map((at) => `--filter=${at}`),
          ...["ls", "--depth", "Infinity", "--json"],
        ],
        ROOT,
      ),
    ),
  )

/**
 * The settings of this workspace an installed project needs the same of, as they are written:
 * which packages may run their build scripts, and which are exempt from the minimum release age.
 */
const installSettings = () => {
  const yaml = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8")
  return ["allowBuilds", "minimumReleaseAgeExclude"]
    .map((key) => new RegExp(`^${key}:\\n(?:[ \\t#].*\\n?)*`, "m").exec(yaml)?.[0] ?? "")
    .map((block) => (block === "" || block.endsWith("\n") ? block : `${block}\n`))
    .join("")
}

/** A utility with a value of its own (`w-[18rem]`), without a variant: what only one source says. */
const OWN_CLASS = /(?<![\w:-])[a-z][a-z0-9-]*-\[[^\]\s"'`\\]+\]/g

const classesIn = (folder) =>
  new Set(
    filesOf(folder)
      .filter((name) => /\.(?:[cm]?js|tsx?)$/.test(name) && !name.endsWith(".d.ts"))
      .flatMap((name) => readFileSync(join(folder, name), "utf8").match(OWN_CLASS) ?? []),
  )

/** A class as a stylesheet writes it. */
const inCss = (name) => name.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`)

/** The folder of the dependency `name` of the installed package at `folder` (pnpm's layout). */
const dependencyOf = (folder, name) =>
  realpathSync(
    join(folder.slice(0, folder.lastIndexOf(`${sep}node_modules${sep}`)), "node_modules", name),
  )

/**
 * Whether `asset` is the chunk of the web side of the plugin `id`, as the core's build names it
 * (`plugin-<id>-[hash].js`): the hash is 8 characters of base64url, `-` and `_` included, so
 * neither its messages (`plugin-<id>-messages-[hash].js`) nor a plugin whose id starts with
 * `<id>-` is taken for it.
 */
export const isWebChunkOf = (id, asset) =>
  asset.startsWith(`plugin-${id}-`) && /^[\w-]{8}\.js$/.test(asset.slice(`plugin-${id}-`.length))

/** Whether something listens on `port` of the loopback address. */
const isListening = (port) =>
  new Promise((done) => {
    const socket = connect({ host: "127.0.0.1", port })
    socket.once("connect", () => {
      socket.destroy()
      done(true)
    })
    socket.once("error", () => done(false))
  })

const waitFor = async (what, check, seconds) => {
  const until = Date.now() + seconds * 1000
  for (;;) {
    const got = await check()
    if (got !== null && got !== undefined && got !== false) return got
    if (Date.now() > until) throw new Error(`${what}: not after ${seconds} s`)
    await new Promise((later) => setTimeout(later, 250))
  }
}

const isRunning = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/**
 * What is wrong with the stores an installed sandbox holds (`ListStoreInfo`), given those its
 * plugins declare (`[{ id, kinds }]`): one line each. Each declared store is held, with its kinds;
 * a store nobody declared is not.
 */
export const storeProblems = (declared, stores) => {
  const problems = []
  if (!Array.isArray(stores)) return ["the store did not answer with a list"]
  for (const { id, kinds } of declared) {
    const store = stores.find((one) => one.owner === id)
    if (store === undefined) {
      problems.push(`${id} declares a store, which is not held`)
      continue
    }
    const held = store.kinds.map(({ kind }) => kind)
    const absent = kinds.filter((kind) => !held.includes(kind))
    if (absent.length > 0) problems.push(`${id}'s store holds no ${absent.join(", ")}`)
  }
  for (const { owner } of stores) {
    if (!declared.some(({ id }) => id === owner))
      problems.push(`${owner} holds a store it does not declare`)
  }
  return problems
}

/**
 * The kinds the installed sandbox's catalog must name, for the plugins given (`[{ name, folder }]`):
 * the action kinds each manifest lists (`actionKinds`) and the target kinds of `TARGET_KINDS`.
 */
const catalogExpected = (plugins) => ({
  targetKinds: plugins.flatMap(({ name }) => TARGET_KINDS[name] ?? []),
  actionKinds: plugins.flatMap(({ folder }) => {
    const { actionKinds } = JSON.parse(readFileSync(join(ROOT, folder, PLUGIN_MANIFEST), "utf8"))
    return Array.isArray(actionKinds) ? actionKinds : []
  }),
})

/**
 * What is wrong with the catalog an installed sandbox answers (`WatchCatalog`, as
 * `{ targetKinds, actionKinds }` of kind names), given the kinds expected of it: one line each.
 */
export const catalogProblems = (expected, catalog) => {
  if (catalog === null || typeof catalog !== "object") return ["the catalog did not answer"]
  const problems = []
  for (const [field, what] of [
    ["targetKinds", "target kind"],
    ["actionKinds", "action kind"],
  ]) {
    const named = Array.isArray(catalog[field]) ? catalog[field] : []
    for (const kind of expected[field]) {
      if (!named.includes(kind)) problems.push(`the catalog names no ${what} ${kind}`)
    }
  }
  return problems
}

/**
 * What is wrong with where a sandbox's plugins wrote what the person writes with them: under the
 * sandbox's home (`<home>/authored/<id>`), never in the project's folder (`<site>/<id>`, where the
 * real app puts it), nor in an `authored` folder of the project. `writers` are the ids whose seed
 * writes there: each must have written something. One line each.
 */
export const authoredProblems = ({ home, site, ids, writers }) => {
  const problems = []
  for (const id of writers) {
    const folder = join(home, "authored", id)
    const wrote = existsSync(folder) && statSync(folder).isDirectory() ? readdirSync(folder) : []
    if (wrote.length === 0)
      problems.push(`${id} wrote nothing under the sandbox's home (${folder})`)
  }
  for (const name of [...new Set([...ids, "authored"])]) {
    if (existsSync(join(site, name))) {
      problems.push(`the sandbox wrote ${name}/ in the project's folder, not under its home`)
    }
  }
  return problems
}

/**
 * What is wrong with an action the installed sandbox launched as I would (`--launch` of
 * `pack-check-plugins.mjs`: `{ subject, status, outputs, declared, error, log }`), given its key
 * (`<kind>:<name>`): its run ended `succeeded`, it set at least one output, and only outputs it
 * declares. One line each; the run's error and log join the first.
 */
export const launchProblems = (key, launched) => {
  if (launched === null || typeof launched !== "object") return [`${key} was not launched`]
  const problems = []
  const outputs = Object.keys(launched.outputs ?? {})
  const declared = Array.isArray(launched.declared) ? launched.declared : []
  if (launched.status !== "succeeded") {
    const error =
      launched.error === null || launched.error === undefined
        ? ""
        : `: ${JSON.stringify(launched.error)}`
    const log =
      typeof launched.log === "string" && launched.log.trim() !== ""
        ? `\n${launched.log.trim()}`
        : ""
    problems.push(`${key} ended ${launched.status ?? "never"}, not succeeded${error}${log}`)
  }
  if (outputs.length === 0) problems.push(`${key} set no output`)
  for (const name of outputs.filter((one) => !declared.includes(one))) {
    problems.push(`${key} set the output ${name}, which it does not declare`)
  }
  return problems
}

/**
 * The files a page of the guide writes, by path: its code blocks that have a title, which is the
 * path. A page that writes one file twice is refused: which one is meant cannot be told.
 */
export const filesOfPage = (text) => {
  const files = new Map()
  for (const [, file, body] of text.matchAll(/^```\w+ title="([^"]+)"\n([\s\S]*?)^```$/gm)) {
    if (files.has(file)) throw new Error(`the page writes ${file} twice`)
    files.set(file, body)
  }
  return files
}

/**
 * What is wrong with the copies of what is shared, given who holds which: `[{ holder, copies }]`,
 * `copies` being the real folder of each module it needs by its name, `undefined` when the holder
 * finds none. One line for each holder that finds no copy, or another one than the first that has one.
 */
export const copyProblems = (names, holders) =>
  names.flatMap((name) => {
    const first = holders.find(({ copies }) => copies[name] !== undefined)
    return holders.flatMap(({ holder, copies }) => {
      if (!(name in copies)) return []
      if (copies[name] === undefined) return [`${holder} finds no ${name}`]
      return copies[name] === first.copies[name]
        ? []
        : [
            `${name} is there twice: ${first.holder} holds ${first.copies[name]} and ${holder} holds ${copies[name]}`,
          ]
    })
  })

/**
 * What is wrong with the versions the published packages ask for of what is shared, given
 * `[{ name, needs }]`: the proof holds each at this checkout's version, whatever they ask for, when
 * a registry would give two versions to two packages that do not ask for the same.
 */
export const rangeProblems = (names, packages) =>
  names.flatMap((shared) => {
    const asking = packages.filter(({ needs }) => needs[shared] !== undefined)
    return new Set(asking.map(({ needs }) => needs[shared])).size < 2
      ? []
      : [
          `${shared} is not asked for at one version: ${asking.map(({ name, needs }) => `${needs[shared]} by ${name}`).join(", ")}`,
        ]
  })

/** What the package at `folder` asks its installer for, by name. */
const needsOf = (folder) => {
  const json = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"))
  return { ...json.dependencies, ...json.peerDependencies }
}

/** The real folder of the package `name` as Node finds it from `folder`, `undefined` if nowhere. */
const foundFrom = (folder, name) => {
  for (let at = folder; ; at = dirname(at)) {
    const found = join(at, "node_modules", name)
    if (existsSync(join(found, "package.json"))) return realpathSync(found)
    if (dirname(at) === at) return undefined
  }
}

/** Says a check that passed. */
const said = (line) => console.log(`ok      ${line}`)

/** The published packages that are plugins, among what `pack` gave. */
const pluginsOf = (packed) =>
  packed.filter(({ folder }) => existsSync(join(ROOT, folder, PLUGIN_MANIFEST)))

/** The manifest's id of a published plugin. */
const idOf = ({ folder }) =>
  JSON.parse(readFileSync(join(ROOT, folder, PLUGIN_MANIFEST), "utf8")).id

/**
 * The `pnpm-workspace.yaml` of a project outside this workspace: the published packages are their
 * archives, and every other one is at the version the published packages have in this checkout.
 */
const workspaceYaml = (packed) => {
  const overrides = new Map([
    ...lockedVersions(),
    ...packed.map(({ name, archive }) => [name, `file:${archive}`]),
  ])
  return `overrides:\n${[...overrides].map(([name, spec]) => `  ${JSON.stringify(name)}: ${JSON.stringify(spec)}\n`).join("")}${installSettings()}`
}

/**
 * Installs the project at `site`, from what this machine's store holds. The packages of Daive come
 * from their archives alone: their scope is sent to an address where nobody answers, so that one
 * asked of a registry fails the install. For another one, pnpm asks the registry what its cache
 * lacks: offline it would leave out, without a word, the binaries of this platform, whose full
 * description an install from a lockfile does not keep.
 */
const install = (site) => {
  writeFileSync(join(site, ".npmrc"), "@daive:registry=http://127.0.0.1:9/\nfetch-retries=0\n")
  run("pnpm", ["install", "--prefer-offline"], site)
}

/** Builds the interface of the project at `site` by its own command: the assets' folder and names. */
const buildOf = (site) => {
  run("pnpm", ["exec", "daive", "build"], site)
  const built = join(site, "node_modules", ".daive", "web")
  if (!existsSync(join(built, "index.html")))
    throw new Error(`daive build wrote no index.html in ${built}`)
  return { folder: join(built, "assets"), assets: readdirSync(join(built, "assets")) }
}

/**
 * Runs the sandbox of the project at `site` by its own command, on the seed `ready` and the home
 * given, and hands it to `use` once its interface answers: where it listens, and `ask`, which runs
 * `pack-check-plugins.mjs` on it with the modules installed in the project. It is then stopped by
 * its pid, whatever happened, and must leave neither its run file nor its ports behind.
 */
const withSandbox = async (site, home, plugins, use) => {
  const stateFile = join(site, ".daive-sandbox.json")
  const sandbox = spawn("pnpm", ["exec", "daive", "sandbox", "--seed", "ready", "--home", home], {
    cwd: site,
    env: environment(),
    stdio: ["ignore", "pipe", "pipe"],
  })
  let output = ""
  sandbox.stdout.on("data", (chunk) => {
    output += chunk
  })
  sandbox.stderr.on("data", (chunk) => {
    output += chunk
  })
  const ended = new Promise((done) => sandbox.on("exit", (code) => done(code ?? 1)))
  let pid = null
  let ports = []
  try {
    const state = await waitFor(
      "the sandbox's run file",
      () => {
        if (sandbox.exitCode !== null) throw new Error(`the sandbox stopped:\n${output}`)
        return existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : null
      },
      120,
    )
    pid = state.pid
    ports = [...new Set([state.serverPort, state.webPort])].filter(Number.isInteger)
    const page = await waitFor(
      "the sandbox's interface",
      async () => {
        if (sandbox.exitCode !== null) throw new Error(`the sandbox stopped:\n${output}`)
        try {
          const answer = await fetch(state.webUrl)
          return answer.ok ? await answer.text() : null
        } catch {
          return null
        }
      },
      120,
    )
    if (!page.includes("<title>Daive</title>"))
      throw new Error(`${state.webUrl} is not Daive's interface`)
    // Asked as the sandbox's own interface asks, from its origin and with its run's access
    // token: `LocalOnly` lets nothing else in. The modules it is asked with are the installed ones,
    // resolved from the installed core and from each installed plugin.
    const core = realpathSync(join(site, "node_modules", "@daive", "core"))
    const installedPlugins = plugins.map(({ name }) =>
      realpathSync(join(site, "node_modules", ...name.split("/"))),
    )
    const ask = (...more) =>
      JSON.parse(
        run(
          process.execPath,
          [
            join(ROOT, "scripts", "pack-check-plugins.mjs"),
            state.url,
            state.webUrl,
            state.accessFile,
            core,
            ...installedPlugins,
            ...more,
          ],
          ROOT,
        ),
      )
    await use({ webUrl: state.webUrl, ask })
  } finally {
    // Only what this script started, by the pid its run file gave (the command's own).
    if (pid !== null && isRunning(pid)) process.kill(pid, "SIGTERM")
    else if (sandbox.exitCode === null) sandbox.kill("SIGTERM")
    await Promise.race([ended, new Promise((later) => setTimeout(later, 20_000))])
  }
  if (sandbox.exitCode === null) throw new Error("the sandbox did not stop")
  if (existsSync(stateFile)) throw new Error("the sandbox left its run file behind")
  const held = []
  for (const port of ports) if (await isListening(port)) held.push(port)
  if (held.length > 0) throw new Error(`the sandbox's ports are still taken: ${held.join(", ")}`)
  said(`the sandbox stopped by its pid, and its ports (${ports.join(", ")}) are free`)
}

/**
 * Installs the packed packages in a project outside this workspace and runs it. `packed` is what
 * `pack` gave for each published package, with its name; `to` is where everything is made.
 */
const prove = async (packed, to) => {
  const site = join(to, "site")
  mkdirSync(site)
  const plugins = pluginsOf(packed)
  const ids = plugins.map(idOf)
  const locked = lockedVersions()
  const versionOf = (name) => packed.find((one) => one.name === name)?.version
  // A plugin's peers that are packed here are listed by the project: pnpm installs a missing peer
  // from the registry, where an override to an archive does not reach. A project installed from a
  // registry gets them without listing them, which this proof therefore does not cover.
  const peers = plugins
    .flatMap((plugin) => plugin.peers)
    .filter((name) => versionOf(name) !== undefined)

  writeFileSync(
    join(site, "package.json"),
    `${JSON.stringify(
      {
        name: "site",
        private: true,
        type: "module",
        dependencies: Object.fromEntries(
          [
            ...new Set([
              "@daive/core",
              "@daive/sandbox",
              ...plugins.map(({ name }) => name),
              ...peers,
            ]),
          ]
            .sort()
            .map((name) => [name, versionOf(name)]),
        ),
        devDependencies: { typescript: locked.get("typescript") },
      },
      null,
      2,
    )}\n`,
  )
  writeFileSync(join(site, "pnpm-workspace.yaml"), workspaceYaml(packed))
  writeFileSync(
    join(site, "daive.config.ts"),
    `import { defineConfig } from "@daive/core"\n\nexport default defineConfig({\n  name: "site",\n  plugins: ${JSON.stringify(plugins.map(({ name }) => name))},\n})\n`,
  )
  writeFileSync(
    join(site, "tsconfig.json"),
    `${JSON.stringify(
      {
        compilerOptions: {
          target: "es2023",
          lib: ["es2023"],
          module: "preserve",
          moduleResolution: "bundler",
          moduleDetection: "force",
          verbatimModuleSyntax: true,
          allowImportingTsExtensions: true,
          erasableSyntaxOnly: true,
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          types: [],
        },
        include: ["daive.config.ts"],
      },
      null,
      2,
    )}\n`,
  )
  writeFileSync(join(site, ".gitignore"), "node_modules/\n.daive/\n.daive-*.json\n")

  install(site)
  said(`installed outside the workspace (${site}), no registry asked for a package of Daive's`)
  run("pnpm", ["exec", "tsc", "--noEmit"], site)
  said("its config typechecks against the published declarations")

  const { folder: built, assets } = buildOf(site)
  const core = realpathSync(join(site, "node_modules", "@daive", "core"))
  const shell = join(core, "src", "web")
  const sdk = dependencyOf(core, "@daive/sdk")
  const css = assets
    .filter((name) => name.endsWith(".css"))
    .map((name) => readFileSync(join(built, name), "utf8"))
    .join("\n")
  const ofShell = classesIn(shell)
  const ofSdk = classesIn(join(sdk, "dist", "ui"))
  const shared = new Set([...ofShell, ...ofSdk])
  // Each side's own classes: the shell compiled from its sources, the SDK's from its built `ui`.
  for (const [what, own] of [
    ["the core's shell", [...ofShell].filter((one) => !ofSdk.has(one))],
    ["the SDK's built ui", [...ofSdk].filter((one) => !ofShell.has(one))],
  ]) {
    if (!own.some((one) => css.includes(inCss(one)))) {
      throw new Error(`the built stylesheet holds no class of ${what}'s own`)
    }
  }
  for (const { name, folder } of plugins) {
    const id = idOf({ folder })
    const installed = realpathSync(join(site, "node_modules", ...name.split("/")))
    if (!existsSync(join(installed, "dist", "web"))) continue
    if (!assets.some((asset) => isWebChunkOf(id, asset))) {
      throw new Error(`the built interface holds no web side of the plugin ${id}`)
    }
    const own = [...classesIn(join(installed, "dist", "web"))].filter((one) => !shared.has(one))
    if (own.length > 0 && !own.some((one) => css.includes(inCss(one)))) {
      throw new Error(
        `the built stylesheet holds no class of the plugin ${id}'s own (${own.join(" ")})`,
      )
    }
    if (own.length === 0)
      console.log(`note    the plugin ${id} has no class of its own to look for`)
  }
  said(
    `built by its own daive command: ${assets.length} assets, the plugins' web sides and classes`,
  )

  // The sandbox, by the project's own command: a home of its own, the scripted Claude Code.
  const home = join(to, "home")
  await withSandbox(site, home, plugins, async ({ webUrl, ask }) => {
    const { plugins: answered, stores, declared, catalog } = ask()
    const wrong = ids.flatMap((id) => {
      const plugin = answered.find((one) => one.id === id)
      if (plugin === undefined) return [`${id} is not there`]
      return plugin.state === "active"
        ? []
        : [`${id} is ${plugin.state}: ${JSON.stringify(plugin.error)}`]
    })
    const unknown = answered.filter((one) => !ids.includes(one.id)).map((one) => one.id)
    if (wrong.length > 0 || unknown.length > 0) {
      throw new Error(
        `the sandbox's plugins: ${[...wrong, ...unknown.map((id) => `${id} is not the project's`)].join("; ")}`,
      )
    }
    said(
      `the sandbox runs on ${webUrl}: ${ids.length === 0 ? "no plugin to list" : `${ids.join(", ")} active`}`,
    )
    // Each store a plugin declares is held by the installed core, with the kinds declared: its
    // rows were counted in the store's SQLite file, which `node:sqlite` opened once installed.
    const missing = storeProblems(declared, stores)
    if (missing.length > 0) throw new Error(`the sandbox's stores: ${missing.join("; ")}`)
    said(
      declared.length === 0
        ? "the store answers; no plugin declares one"
        : `the store answers: ${stores.map(({ owner, kinds }) => `${owner} (${kinds.map(({ kind, rows }) => `${rows} ${kind}`).join(", ")})`).join("; ")}`,
    )
    // The kinds the installed plugins register, as the installed core's catalog names them.
    const expected = catalogExpected(plugins)
    const unnamed = catalogProblems(expected, catalog)
    if (unnamed.length > 0) throw new Error(`the sandbox's catalog: ${unnamed.join("; ")}`)
    said(
      `the catalog names the target kinds ${expected.targetKinds.join(", ") || "(none expected)"} and the action kinds ${expected.actionKinds.join(", ") || "(none expected)"}`,
    )
    // What a seed writes as the person's is under the sandbox's home, never in the project.
    const writers = plugins.filter(({ name }) => AUTHORED_BY_SEED[name] !== undefined).map(idOf)
    const misplaced = authoredProblems({ home, site, ids, writers })
    if (misplaced.length > 0)
      throw new Error(`the sandbox's authored files: ${misplaced.join("; ")}`)
    said(
      writers.length === 0
        ? "no plugin's seed writes as the person; none wrote in the project's folder"
        : `${writers.join(", ")} wrote under the sandbox's home (${join(home, "authored")}), nothing in the project's folder`,
    )
    // A seeded action launched as I would, from the installed layout, to its end.
    for (const { name } of plugins) {
      const proof = LAUNCHED_BY_PROOF[name]
      if (proof === undefined) continue
      const { launched } = ask("--launch", proof.action)
      const failed = launchProblems(proof.action, launched)
      if (failed.length > 0) throw new Error(`the sandbox's launch: ${failed.join("; ")}`)
      said(
        `${proof.action} launched as mine and ended succeeded with ${Object.keys(launched.outputs).join(", ")}: ${proof.proves}`,
      )
    }
    // What a plugin's page asks its server, answered from the installed layout.
    for (const plugin of plugins) {
      const { name } = plugin
      const proof = CALLED_BY_PROOF[name]
      if (proof === undefined) continue
      const module = realpathSync(join(site, "node_modules", ...name.split("/"), proof.module))
      const { called } = ask(
        ...["--call", idOf(plugin), module, proof.group, proof.rpc],
        ...["--payload", JSON.stringify(proof.payload)],
      )
      const wrong = proof.wrong(called)
      if (wrong !== null) throw new Error(`${name}, ${proof.rpc}: ${wrong}`)
      said(`${name} answers ${proof.rpc}: ${proof.proves}`)
    }
  })
}

/**
 * What a project asks a registry for where the guide links the clone's own copy of `name`
 * (`link:../daive/<folder>`): the version of that copy, read in this checkout, which must hold it.
 * Any other spec is kept as written.
 */
const versionOfLink = (name, spec) => {
  const folder = /^link:\.\.\/daive\/(.+)$/.exec(spec)?.[1]
  if (folder === undefined) return spec
  const file = join(ROOT, folder, "package.json")
  if (!existsSync(file)) throw new Error(`it links ${name} to ${folder}, which is not there`)
  const json = JSON.parse(readFileSync(file, "utf8"))
  if (json.name !== name) throw new Error(`it links ${name} to ${folder}, which is ${json.name}`)
  return json.version
}

/**
 * Writes the project of the guide's first page outside this workspace, as that page writes it, and
 * proves the plugin it holds. `packed` and `to` are `prove`'s.
 */
const proveGuide = async (packed, to) => {
  const site = join(to, "guide")
  /** Runs `check`; its failure says what of the plugin written in the project broke. */
  const part = async (what, check) => {
    try {
      return await check()
    } catch (error) {
      throw new Error(
        `A plugin written in a project (${GUIDE}): ${what}.\n${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
  const plugins = pluginsOf(packed)

  await part("the page does not write a project", () => {
    const files = filesOfPage(readFileSync(join(ROOT, GUIDE), "utf8"))
    const written = (file) => {
      const text = files.get(file)
      if (text === undefined) throw new Error(`it writes no ${file}`)
      return text
    }
    written(".gitignore")
    const json = JSON.parse(written("package.json"))
    for (const group of [json.dependencies, json.devDependencies]) {
      for (const [name, spec] of Object.entries(group)) group[name] = versionOfLink(name, spec)
    }
    for (const { name, version } of plugins) json.dependencies[name] = version
    files.set("package.json", `${JSON.stringify(json, null, 2)}\n`)
    // The published plugins are listed before the project's own.
    const listed = `plugins: [${JSON.stringify(GUIDE_PLUGIN.folder)}]`
    if (!written("daive.config.ts").includes(listed)) {
      throw new Error(`its daive.config.ts does not say ${listed}`)
    }
    const all = JSON.stringify([...plugins.map(({ name }) => name), GUIDE_PLUGIN.folder])
    files.set("daive.config.ts", written("daive.config.ts").replace(listed, `plugins: ${all}`))
    files.set("pnpm-workspace.yaml", workspaceYaml(packed))
    files.set(GUIDE_TEST.file, GUIDE_TEST.text)
    for (const [file, text] of files) {
      mkdirSync(dirname(join(site, file)), { recursive: true })
      writeFileSync(join(site, file), text)
    }
  })

  await part("what the page lists does not install", () => install(site))
  await part("what it shares with Daive is not one copy", () => {
    const names = [...packed.map(({ name }) => name), "@effect/atom-react", "lucide-react"]
    const holders = [
      ["the project", site, needsOf(site)],
      ["the plugin", join(site, GUIDE_PLUGIN.folder), needsOf(site)],
      ...names
        .map((name) => [name, realpathSync(join(site, "node_modules", name))])
        .map(([name, folder]) => [name, folder, needsOf(folder)]),
    ].map(([holder, folder, needs]) => ({
      holder,
      copies: Object.fromEntries(
        SHARED.filter((name) => needs[name] !== undefined).map((name) => [
          name,
          foundFrom(folder, name),
        ]),
      ),
    }))
    const problems = [...rangeProblems(SHARED, packed), ...copyProblems(SHARED, holders)]
    if (problems.length > 0) throw new Error(problems.join("\n"))
  })
  said(`the guide's project installed (${site}): one copy of ${SHARED.join(", ")}`)

  // By the page's own scripts, and by the project's own commands: one it lacks would be found on
  // this machine's `PATH`.
  await part("its package.json lacks a command its scripts run", () => {
    const lacks = ["daive", "tsc", "vitest"].filter(
      (name) => !existsSync(join(site, "node_modules", ".bin", name)),
    )
    if (lacks.length > 0) throw new Error(`the project installs no ${lacks.join(", ")}`)
    const { sandbox } = JSON.parse(readFileSync(join(site, "package.json"), "utf8")).scripts
    if (sandbox !== "daive sandbox") throw new Error(`its script "sandbox" is ${sandbox}`)
  })
  await part("it does not typecheck", () => run("pnpm", ["run", "typecheck"], site))
  await part("its test fails", () => run("pnpm", ["run", "test"], site))
  said("its plugin typechecks, and its test passes on the installed harness")

  await part("its web side is not in the built interface", () => {
    const { assets } = buildOf(site)
    if (!assets.some((asset) => isWebChunkOf(GUIDE_PLUGIN.id, asset))) {
      throw new Error(`no plugin-${GUIDE_PLUGIN.id}-*.js among ${assets.length} assets`)
    }
  })
  said("its web side is in the built interface")

  await part("its sandbox does not answer", () =>
    withSandbox(site, join(to, "guide-home"), plugins, async ({ ask }) => {
      const [module, group, rpc] = GUIDE_PLUGIN.call
      const asked = [GUIDE_PLUGIN.id, join(site, module), group, rpc]
      const { plugins: answered, called } = ask("--call", ...asked)
      const own = answered.find(({ id }) => id === GUIDE_PLUGIN.id)
      if (own?.state !== "active") {
        throw new Error(
          `the plugin ${GUIDE_PLUGIN.id} is ${own?.state ?? "not there"}: ${JSON.stringify(own?.error ?? null)}`,
        )
      }
      if (!Array.isArray(called) || called.length === 0) {
        throw new Error(`${rpc} answered ${JSON.stringify(called)}, not the issues of the page`)
      }
      said(`its plugin is active in the sandbox, and ${rpc} answers ${called.length} issues`)
    }),
  )
}

const main = async () => {
  const options = process.argv.slice(2)
  const archivesAt = options.indexOf("--archives")
  const archives = archivesAt === -1 ? null : options.splice(archivesAt, 2)[1]
  const unknown = options.filter((option) => option !== "--static" && option !== "--keep")
  if (unknown.length > 0) throw new Error(`Unknown option ${unknown.join(" ")}`)
  if (archives !== null && (archives === undefined || options.includes("--static"))) {
    throw new Error("--archives takes a folder, and the whole proof")
  }
  const to = realpathSync(mkdtempSync(join(tmpdir(), "daive-pack-")))
  const keep = options.includes("--keep")
  const packed = []
  let failed = 0
  try {
    for (const { folder } of published()) {
      const { archive, root } = pack(folder, to)
      const { name, version, count, problems } = problemsOf(folder, root)
      const { peerDependencies = {} } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
      const peers = Object.keys(peerDependencies)
      packed.push({ folder, name, version, archive, peers, needs: needsOf(root) })
      console.log(
        `${problems.length === 0 ? "ok    " : "failed"}  ${name}@${version}  ${count} files  (${folder})`,
      )
      for (const problem of problems) console.log(`          ${problem}`)
      if (problems.length > 0) failed += 1
    }
    if (failed > 0) {
      console.error(`\n${failed} published package(s) would not install as they are.`)
      process.exitCode = 1
    } else if (!options.includes("--static")) {
      console.log("")
      await prove(packed, to)
      console.log("")
      await proveGuide(packed, to)
      if (archives !== null) {
        for (const { archive } of packed) copyFileSync(archive, join(archives, basename(archive)))
      }
    }
  } finally {
    if (keep) console.log(`\nWhat was made is in ${to}`)
    else rmSync(to, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`failed  ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
