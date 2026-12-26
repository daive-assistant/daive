/**
 * The layers inside the core's server (`packages/core/src/server`): a context is `domain/` (pure),
 * `application/` (use cases), `ports/` (what it needs from outside, types only), `adapters/`
 * (implementations of the ports) and `rpc/` (handlers that delegate), shown to the others by its
 * `index.ts` alone. The contexts depend on each other along an acyclic graph.
 *
 * Every context of the table holds a file to judge, and so do `app/` and the roots (`idle.ts`):
 * a context whose folder is gone, or the whole server once moved, fails. The flat files of the
 * server's folder are the roots of composition: `main.ts`, the real entry, and `composition.ts`,
 * what `@daive/core/composition` hands the sandbox.
 *
 * The server leaves its folder for the reader of a project, through its index
 * (`packages/core/src/project/index.ts`): the command and the build read projects too; and for what
 * it says to the keeper (`packages/core/src/keeper/index.ts`), which runs in a process of its own.
 */

import type { Judged } from "./idle.ts"
import { codeOf, findCycle, importsOf, resolveRelative, type Source } from "./scan.ts"

export const SRC = "packages/core/src/server"

/** What the server may import of its package outside its folder, besides itself. */
export const OUTSIDE: ReadonlyArray<string> = [
  "packages/core/src/project/index.ts",
  "packages/core/src/keeper/index.ts",
]

/** The contexts and the contexts each may depend on. `app` is the one wiring of all. */
export const CONTEXTS: Readonly<Record<string, ReadonlyArray<string>>> = {
  platform: [],
  plugins: ["platform"],
  workspaces: ["platform"],
  secrets: ["platform"],
  settings: ["platform", "secrets"],
  shadow: ["platform"],
  sessions: ["platform", "settings", "workspaces", "shadow"],
  events: ["platform"],
  clock: ["platform", "events"],
  notifications: ["platform", "settings"],
  store: ["platform"],
  catalog: ["workspaces", "sessions"],
  runs: ["platform", "secrets", "settings", "workspaces", "catalog", "events", "shadow"],
  triggers: ["platform", "settings", "events", "runs"],
  attention: ["platform", "clock"],
  work: ["platform", "sessions", "runs"],
  reviews: ["platform", "workspaces", "sessions"],
  schemas: ["platform", "sessions", "catalog"],
  variables: ["platform"],
  customEvents: ["platform", "sessions", "events", "schemas"],
  spaces: ["platform", "workspaces", "sessions", "events", "catalog", "runs"],
  radar: ["platform", "workspaces", "sessions", "events"],
  dave: ["platform", "sessions", "runs"],
  permissions: [],
}

/** The folder that wires every context together. */
export const APP = "app"
/**
 * The folders of composition roots, besides the files of the server's folder itself: no context,
 * and judged as a root is (a context reached through its `index.ts` or its adapters, imported by no
 * context nor by `app/`). None at milestone 0: the test harness is `packages/core/src/testing`, the
 * sandbox is a package of its own.
 */
export const ROOT_FOLDERS: ReadonlyArray<string> = []

type Layer = "domain" | "application" | "ports" | "adapters" | "rpc" | "index"

type Place =
  | { readonly kind: "context"; readonly context: string; readonly layer: Layer }
  | { readonly kind: "app" }
  | { readonly kind: "root" }
  | { readonly kind: "unknown"; readonly folder: string }

const LAYERS: ReadonlyArray<string> = ["domain", "application", "ports", "adapters", "rpc"]

/** Where a file of the server stands. */
export const placeOf = (path: string): Place => {
  const parts = path.slice(SRC.length + 1).split("/")
  const [first = "", second = ""] = parts
  if (parts.length === 1 || ROOT_FOLDERS.includes(first)) return { kind: "root" }
  if (first === APP) return { kind: "app" }
  if (!(first in CONTEXTS)) return { kind: "unknown", folder: first }
  if (parts.length === 2 && second === "index.ts")
    return { kind: "context", context: first, layer: "index" }
  // A file kept flat in its context (`platform/Config.ts`) is a use case or a service.
  const layer = LAYERS.includes(second) && parts.length > 2 ? (second as Layer) : "application"
  return { kind: "context", context: first, layer }
}

/** What each layer may import from its own context. */
const SAME_CONTEXT: Readonly<Record<Layer, ReadonlyArray<Layer>>> = {
  domain: ["domain"],
  ports: ["domain", "ports"],
  application: ["domain", "ports", "application"],
  adapters: ["domain", "ports", "adapters", "application"],
  rpc: ["domain", "ports", "application"],
  index: ["domain", "ports", "application", "adapters", "rpc", "index"],
}

/** The modules of `effect` that do something: a `domain/` file does not import them. */
const EFFECTFUL = new Set([
  "Effect",
  "Layer",
  "Context",
  "Stream",
  "Queue",
  "PubSub",
  "Ref",
  "SubscriptionRef",
  "Fiber",
  "Scope",
  "FileSystem",
  "Path",
  "Clock",
  "Console",
  "Random",
  "Channel",
  "Sink",
  "Logger",
  "ManagedRuntime",
])

/** What a `domain/` file may import that is not relative. */
const PURE_MODULE = /^(?:effect|@daive\/sdk\/(?:contracts|i18n))$/

/** Why a `domain/` file may not import a module that is not relative, if it may not. */
const domainImportProblem = (
  specifier: string,
  names: ReadonlyArray<string>,
): string | undefined => {
  const subpath = /^effect\/(.+)$/.exec(specifier)?.[1]
  if (subpath !== undefined) {
    if (EFFECTFUL.has(subpath)) return `domain/ is pure: ${specifier}`
    // `effect/Schema`, `effect/Option`…: a data module. `effect/http`, `effect/rpc`…: not.
    return /^[A-Z]/.test(subpath)
      ? undefined
      : `domain/ imports only effect data modules, contracts and i18n: ${specifier}`
  }
  if (!PURE_MODULE.test(specifier)) {
    return `domain/ imports only effect data modules, contracts and i18n: ${specifier}`
  }
  const effectful = names.filter((name) => EFFECTFUL.has(name))
  return specifier === "effect" && effectful.length > 0
    ? `domain/ is pure: ${effectful.join(", ")}`
    : undefined
}

export interface LayerViolation {
  readonly path: string
  readonly line: number
  readonly message: string
}

/** The edges between contexts that the sources draw (through their `index.ts` imports). */
export const contextEdges = (
  sources: ReadonlyArray<Source>,
): ReadonlyMap<string, ReadonlySet<string>> => {
  const edges = new Map<string, Set<string>>()
  for (const source of sources) {
    const from = placeOf(source.path)
    if (from.kind !== "context") continue
    for (const ref of importsOf(source.text)) {
      if (!ref.specifier.startsWith(".")) continue
      const to = placeOf(resolveRelative(source.path, ref.specifier))
      if (to.kind === "context" && to.context !== from.context) {
        edges.set(from.context, (edges.get(from.context) ?? new Set()).add(to.context))
      }
    }
  }
  return edges
}

/** What the sources of the server break of the layering rules. */
export const layerViolations = (sources: ReadonlyArray<Source>): ReadonlyArray<LayerViolation> => {
  const found: LayerViolation[] = []

  for (const source of sources) {
    const { path } = source
    const place = placeOf(path)
    const fail = (line: number, message: string) => found.push({ path, line, message })

    if (place.kind === "unknown") {
      fail(
        1,
        `${SRC}/${place.folder}/ is not a context: declare it in CONTEXTS (test/architecture/server-layers.rules.ts)`,
      )
      continue
    }

    const code = codeOf(source.text)
    if (place.kind === "context" && place.layer === "domain") {
      for (const match of code.matchAll(
        /\b(?:Context\.Service|Layer\.[a-z]\w*|Effect\.[a-z]\w*)/g,
      )) {
        fail(code.slice(0, match.index).split("\n").length, `domain/ is pure: ${match[0]}`)
      }
    }
    if (place.kind === "context" && place.layer === "ports") {
      for (const match of code.matchAll(/\b(?:Layer|Effect)\.[a-z]\w*/g)) {
        fail(code.slice(0, match.index).split("\n").length, `ports/ holds types only: ${match[0]}`)
      }
    }

    for (const ref of importsOf(source.text)) {
      const { specifier } = ref
      if (ref.kind === "glob") continue

      if (!specifier.startsWith(".")) {
        if (place.kind === "context" && place.layer === "domain") {
          const problem = domainImportProblem(specifier, ref.names)
          if (problem !== undefined) fail(ref.line, problem)
        }
        continue
      }

      const target = resolveRelative(path, specifier)
      if (!target.startsWith(`${SRC}/`)) {
        if (!OUTSIDE.includes(target)) fail(ref.line, `${specifier} leaves ${SRC}`)
        else if (place.kind === "context" && place.layer === "domain") {
          fail(ref.line, `domain/ is pure: it reads no project (${specifier})`)
        }
        continue
      }
      const to = placeOf(target)
      if (to.kind === "unknown") continue // reported on its own file

      if (place.kind === "root") {
        if (to.kind === "context" && to.layer !== "index" && to.layer !== "adapters") {
          fail(
            ref.line,
            `a composition root reaches a context through its index.ts or its adapters: ${specifier}`,
          )
        }
      } else if (place.kind === "app") {
        if (to.kind === "root") fail(ref.line, `app/ does not import the roots: ${specifier}`)
        if (to.kind === "context" && to.layer !== "index" && to.layer !== "adapters") {
          fail(
            ref.line,
            `app/ reaches a context through its index.ts or its adapters: ${specifier}`,
          )
        }
      } else if (to.kind === "app" || to.kind === "root") {
        fail(
          ref.line,
          `a context does not import ${to.kind === "app" ? "app/" : "a root"}: ${specifier}`,
        )
      } else if (to.context === place.context) {
        if (!SAME_CONTEXT[place.layer].includes(to.layer)) {
          fail(ref.line, `${place.layer}/ may not import ${to.layer}/ of its context: ${specifier}`)
        }
      } else if (place.layer === "domain") {
        fail(ref.line, `domain/ imports no other context: ${specifier}`)
      } else if (to.layer !== "index") {
        fail(ref.line, `${to.context} is reached through ${to.context}/index.ts, not ${specifier}`)
      } else if (!(CONTEXTS[place.context] ?? []).includes(to.context)) {
        fail(ref.line, `${place.context} may not depend on ${to.context} (CONTEXTS)`)
      }
    }
  }

  const present = new Set(
    sources.flatMap((s) => (placeOf(s.path).kind === "context" ? [s.path] : [])),
  )
  for (const context of Object.keys(CONTEXTS)) {
    const files = [...present].filter((path) => path.startsWith(`${SRC}/${context}/`))
    if (files.length > 0 && !present.has(`${SRC}/${context}/index.ts`)) {
      found.push({
        path: `${SRC}/${context}`,
        line: 1,
        message: "a context has an index.ts: its public surface",
      })
    }
  }

  const cycle = findCycle(contextEdges(sources))
  if (cycle !== undefined) {
    found.push({
      path: SRC,
      line: 1,
      message: `the contexts depend on each other in a loop: ${cycle.join(" → ")}`,
    })
  }
  return found
}

/** What the rules judged of the sources (`idle.ts`): each context, `app/`, and the roots. */
export const serverLayersJudged = (sources: ReadonlyArray<Source>): ReadonlyArray<Judged> => {
  const places = sources.map((source) => ({ path: source.path, place: placeOf(source.path) }))
  const rule = (what: string) => `the layers of the server, ${what}`
  return [
    ...Object.keys(CONTEXTS).map((context) => ({
      rule: rule(`the context ${context} (${SRC}/${context})`),
      count: places.filter(({ place }) => place.kind === "context" && place.context === context)
        .length,
    })),
    {
      rule: rule(`the wiring (${SRC}/${APP})`),
      count: places.filter(({ place }) => place.kind === "app").length,
    },
    {
      rule: rule(`the roots of composition (${SRC}/*.ts)`),
      count: places.filter(({ path }) => !path.slice(SRC.length + 1).includes("/")).length,
    },
    ...ROOT_FOLDERS.map((folder) => ({
      rule: rule(`the roots of composition (${SRC}/${folder})`),
      count: places.filter(({ path }) => path.startsWith(`${SRC}/${folder}/`)).length,
    })),
  ]
}
