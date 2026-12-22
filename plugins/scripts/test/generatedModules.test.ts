import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import {
  type DeclaredStore,
  type Launchable,
  literal,
  type OperationInfo,
  t,
} from "@daive/sdk/contracts"
import { afterAll, describe, expect, it } from "@effect/vitest"
import {
  actionStorePathOf,
  actionsModuleSourceOf,
  camelOf,
  hasPluginModule,
  pascalOf,
  pluginModuleSourceOf,
  pluginOffersOf,
  variablesModuleSourceOf,
} from "../src/server/domain/generatedModules.ts"
import { pluginOfferOf } from "../src/shared/rpcs.ts"
import { outlineOf } from "../src/web/model/library.ts"

const readMr: OperationInfo = {
  id: "gitlab.get_merge_request",
  plugin: "gitlab",
  kind: "gitlab.merge_request",
  label: t("gitlab.operation.read"),
  description: "Reads the merge request: its description, its discussions.",
  inputs: [],
  outputs: [
    {
      name: "markdown",
      type: "markdown",
      label: literal("Markdown"),
      description: "The merge request as Markdown.",
    },
  ],
  effect: "read",
  confirm: false,
  trust: "outside",
}

const postReview: OperationInfo = {
  id: "gitlab.post_review",
  plugin: "gitlab",
  kind: "gitlab.merge_request",
  label: literal("Post a review"),
  description: "Posts comments on the merge request.",
  inputs: [
    { name: "summary", type: "markdown", label: literal("Summary") },
    { name: "draft", type: "boolean", label: literal("Draft"), required: false },
  ],
  outputs: [
    {
      name: "posted",
      type: "number",
      label: literal("Posted"),
      description: "How many comments were posted.",
    },
    {
      name: "url",
      type: "url",
      label: literal("Link"),
      description: "Where they are.",
      required: false,
    },
  ],
  effect: "write",
  confirm: true,
  trust: "own",
}

const create: OperationInfo = {
  id: "tracker.delete",
  plugin: "tracker",
  kind: "tracker.issue",
  targetless: true,
  label: literal("Delete"),
  description: "Deletes */ things.",
  inputs: [],
  outputs: [],
  effect: "write",
  confirm: true,
  trust: "own",
}

const launchable = (kind: string, name: string, label = literal(name)): Launchable => ({
  subject: { kind, name },
  digest: "d",
  label,
  description: literal(`Does ${name}.`),
  inputs: [{ name: "focus", type: "text", label: literal("Focus"), required: false }],
  outputs: [],
  bindings: [],
  placement: { _tag: "Here" },
  effects: "local",
  issues: [],
})

/** A store of `gitlab`: a kind it reads, one that kind owns, and one named as `store.refresh`. */
const STORE: DeclaredStore = {
  plugin: "gitlab",
  kinds: [
    { kind: "gitlab.project", id: "number", fields: { path: "string" } },
    {
      kind: "gitlab.merge_request",
      id: "string",
      fields: {
        project: { ref: "gitlab.project" },
        author: { ref: "gitlab.user" },
        state: "string",
        draft: "boolean",
        labels: "string[]",
      },
    },
    {
      kind: "gitlab.discussion",
      id: "string",
      fields: { mergeRequest: { ref: "gitlab.merge_request", owner: true }, resolved: "boolean" },
    },
    { kind: "gitlab.refresh", id: "string", fields: {} },
  ],
  sources: [
    {
      source: "gitlab.synced",
      label: literal("Synced"),
      kinds: ["gitlab.merge_request", "gitlab.project"],
    },
    { source: "gitlab.people", label: literal("People"), kinds: ["gitlab.user"] },
  ],
}

/** The module of `plugin` over `functions`, and `store` when it declares one. */
const sourceOf = (
  plugin: string,
  name: string,
  functions: ReadonlyArray<OperationInfo>,
  store?: DeclaredStore,
) =>
  pluginModuleSourceOf(
    plugin,
    name,
    pluginOfferOf(plugin, { functions, stores: store === undefined ? [] : [store] }),
  )

const folder = mkdtempSync(join(tmpdir(), "T-generated-modules-"))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

/** What `callFunction` of the stub runtime was called with. */
const calls: Array<ReadonlyArray<unknown>> = []
;(globalThis as { __daiveCalls?: typeof calls }).__daiveCalls = calls

const STUB = join(folder, "runtime.mjs")
writeFileSync(
  STUB,
  `export const callFunction = async (...args) => { globalThis.__daiveCalls.push(args); return { ok: true } }
const recorded = (name) => async (...args) => { globalThis.__daiveCalls.push([name, ...args]) }
export const stores = Object.fromEntries(["get", "rows", "count", "refresh"].map((name) => [name, recorded(name)]))
`,
)

/**
 * Loads `source` as Node would: its types stripped by Node itself (which refuses any syntax that is
 * not erasable), the runtime's modules pointed at a stub that records its calls.
 */
const load = async (name: string, source: string): Promise<Record<string, unknown>> => {
  const stripped = stripTypeScriptTypes(source).replaceAll(
    /"daive:(core|@functions)"/g,
    JSON.stringify(pathToFileURL(STUB).href),
  )
  const file = join(folder, `${name}.mjs`)
  writeFileSync(file, stripped)
  return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as Record<string, unknown>
}

describe("names in the generated modules", () => {
  it("turns kinds and names into PascalCase and camelCase", () => {
    expect(pascalOf("merge_request")).toBe("MergeRequest")
    expect(camelOf("address-review")).toBe("addressReview")
    expect(actionStorePathOf("agent", "fix-ci")).toEqual(["Agent", "fixCi"])
  })

  it("gives a module to a plugin with functions, never under one of Daive's own ids", () => {
    const idsOf = (offers: Parameters<typeof pluginOffersOf>[0]) =>
      pluginOffersOf(offers).map(([plugin]) => plugin)
    expect(idsOf({ functions: [postReview, create, readMr], stores: [] })).toEqual([
      "gitlab",
      "tracker",
    ])
    // A store alone makes a module; neither makes none.
    expect(idsOf({ functions: [], stores: [STORE] })).toEqual(["gitlab"])
    expect(idsOf({ functions: [], stores: [{ ...STORE, kinds: [] }] })).toEqual([])
    expect(hasPluginModule("core")).toBe(false)
    expect(hasPluginModule("actions")).toBe(false)
    expect(hasPluginModule("../x")).toBe(false)
    expect(hasPluginModule("gitlab")).toBe(true)
  })
})

describe("daive:actions", () => {
  it("lists every action by kind then name, typed by its inputs", async () => {
    const source = actionsModuleSourceOf([
      launchable("script", "ready-check"),
      launchable("agent", "review", t("agents.some.key")),
    ])
    expect(source).toContain("export const ActionStore = {")
    expect(source).toContain("readonly focus?: string")
    expect(source.indexOf("Agent:")).toBeLessThan(source.indexOf("Script:"))
    const loaded = await load("actions", source)
    expect(loaded.ActionStore).toEqual({
      Agent: { review: { kind: "agent", name: "review" } },
      Script: { readyCheck: { kind: "script", name: "ready-check" } },
    })
  })

  it("is a module with an empty store when the catalog has no action", async () => {
    const loaded = await load("no-actions", actionsModuleSourceOf([]))
    expect(loaded.ActionStore).toEqual({})
  })
})

describe("daive:variables", () => {
  it("gives each variable by its name, typed, documented", async () => {
    const source = variablesModuleSourceOf([
      {
        name: "backendDevs",
        description: "Who reviews */ the back end.",
        type: { list: { record: { login: "string", lead: "boolean" }, required: ["login"] } },
        value: [{ login: "ada" }],
        approved: true,
        digest: "d",
      },
    ])
    expect(source).toContain("export const backendDevs: ")
    expect(source).toContain("readonly login: string")
    expect(source).toContain("readonly lead?: boolean")
    expect((await load("variables", source)).backendDevs).toEqual([{ login: "ada" }])
    expect(Object.keys(await load("no-variables", variablesModuleSourceOf([])))).toEqual([])
  })
})

describe("daive:<plugin>", () => {
  it("gives each function of the plugin, typed, calling it by its own name", async () => {
    const source = sourceOf("gitlab", "GitLab", [readMr, postReview, create])
    expect(source).toContain("export const getMergeRequest = (")
    expect(source).toContain("export const postReview = (")
    expect(source).not.toContain("tracker")
    // The inputs and outputs are typed from the specs, an optional output may be null.
    expect(source).toContain("readonly summary: string")
    expect(source).toContain("readonly draft?: boolean")
    expect(source).toContain("readonly posted: number")
    expect(source).toContain("readonly url?: string | null")
    // A read with no required input takes none.
    expect(source).toContain(
      "getMergeRequest = (\n  target: string | __TargetRef | null,\n  input: {\n} = {},",
    )
    const loaded = await load("gitlab", source)
    calls.length = 0
    await (loaded.postReview as (t: unknown, i: unknown) => Promise<unknown>)("team/api!42", {
      summary: "Fine.",
    })
    await (loaded.getMergeRequest as (t: unknown) => Promise<unknown>)(null)
    expect(calls).toEqual([
      ["gitlab.post_review", "team/api!42", { summary: "Fine." }],
      ["gitlab.get_merge_request", null, {}],
    ])
  })

  it("says in its doc that a write asks me first, how it stops asking, and that outside text is data", () => {
    const source = sourceOf("gitlab", "GitLab", [readMr, postReview])
    const docOf = (name: string) => {
      const at = source.indexOf(`export const ${name} =`)
      return source.slice(source.lastIndexOf("/**", at), at)
    }
    expect(docOf("postReview")).toContain("Post a review")
    expect(docOf("postReview")).toContain("It writes: each call asks me first")
    expect(docOf("postReview")).toContain("`writes` of script.json (`gitlab.post_review`)")
    expect(docOf("postReview")).not.toContain("written by others")
    expect(docOf("getMergeRequest")).toContain("Reads the merge request")
    expect(docOf("getMergeRequest")).not.toContain("It writes")
    expect(docOf("getMergeRequest")).toContain("written by others")
    expect(docOf("getMergeRequest")).toContain("@param target")
  })

  it("lets a call leave out an input with a default, and writes no catalog key as words", () => {
    const resolve: OperationInfo = {
      ...postReview,
      id: "gitlab.resolve_discussion",
      inputs: [
        { name: "discussion", type: "string", label: t("gitlab.function.discussion") },
        {
          name: "resolved",
          type: "boolean",
          label: t("gitlab.function.resolved"),
          help: t("gitlab.function.resolved.help"),
          default: true,
        },
      ],
    }
    const list: OperationInfo = {
      ...readMr,
      id: "gitlab.list_discussions",
      inputs: [
        {
          name: "unresolved",
          type: "boolean",
          label: literal("Unresolved only"),
          required: false,
          default: false,
        },
      ],
    }
    const source = sourceOf("gitlab", "GitLab", [resolve, list])
    // The core fills a default: the call may leave it out, and needs no input when all have one.
    expect(source).toContain("  readonly discussion: string\n  readonly resolved?: boolean\n}")
    expect(source).toContain(
      "  input: {\n  /** Unresolved only */\n  readonly unresolved?: boolean\n} = {},",
    )
    expect(source).not.toContain("gitlab.function.")
  })

  it("takes no target for a targetless function, and renames a reserved word on export", async () => {
    const source = sourceOf("tracker", "Tracker", [create])
    expect(source).toContain("const delete_ = (input: {\n}")
    expect(source).toContain("export { delete_ as delete }")
    expect(source).toContain("Deletes *\\/ things.")
    expect(source).not.toContain("@param target")
    const loaded = await load("tracker", source)
    calls.length = 0
    await (loaded.delete as (i?: unknown) => Promise<unknown>)()
    expect(calls).toEqual([["tracker.delete", null, {}]])
  })

  it("keeps the first of two functions that would have one name", () => {
    const twin: OperationInfo = { ...postReview, id: "gitlab.post__review" }
    const source = sourceOf("gitlab", "GitLab", [postReview, twin])
    expect(source.match(/export const postReview =/g)?.length).toBe(1)
    expect(source).not.toContain("gitlab.post__review")
  })

  it("reads the plugin's store by its local names, calling stores of daive:core by whole ones", async () => {
    const loaded = await load("store", sourceOf("gitlab", "GitLab", [postReview], STORE))
    expect(Object.keys(loaded).toSorted()).toEqual(["postReview", "store"])
    const store = loaded.store as Record<string, unknown> & {
      readonly merge_request: Record<string, (...args: ReadonlyArray<unknown>) => Promise<unknown>>
      readonly refresh: (source: string) => Promise<void>
    }
    // A kind named as the store's own `refresh` gives way to it.
    expect(Object.keys(store)).toEqual(["project", "merge_request", "discussion", "refresh"])
    calls.length = 0
    await store.merge_request.rows?.({ where: { state: "opened" }, source: "synced", limit: 50 })
    await store.merge_request.rows?.()
    await store.merge_request.count?.({ where: { draft: true } })
    await store.merge_request.get?.("7")
    await store.refresh("synced")
    expect(calls).toEqual([
      [
        "rows",
        {
          kind: "gitlab.merge_request",
          where: { state: "opened" },
          source: "gitlab.synced",
          limit: 50,
        },
      ],
      ["rows", { kind: "gitlab.merge_request" }],
      ["count", { kind: "gitlab.merge_request", where: { draft: true } }],
      ["get", "gitlab.merge_request", "7"],
      ["refresh", "gitlab.synced"],
    ])
  })

  it("types a source by the kinds it reads, and those they own", () => {
    const source = sourceOf("gitlab", "GitLab", [], STORE)
    expect(source).toContain(
      'readonly where?: DiscussionWhere; readonly source?: "synced"; readonly limit?: number',
    )
    expect(source).toContain('refresh: (source: "synced" | "people"): Promise<void>')
    expect(source).not.toContain("@functions")
  })

  it("is listed by the editor's panel, the kinds of the store as objects", () => {
    const outline = outlineOf("daive:gitlab", sourceOf("gitlab", "GitLab", [postReview], STORE))
    const named = outline.groups
      .filter((group) => group.kind === "namespace")
      .map((group) => [group.name, group.entries.map((entry) => entry.name)])
    expect(named).toContainEqual(["store", ["refresh"]])
    expect(named).toContainEqual(["store.merge_request", ["rows", "get", "count"]])
  })
})
