import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { type Launchable, literal, type OperationInfo, t } from "@daive/sdk/contracts"
import { afterAll, describe, expect, it } from "@effect/vitest"
import {
  actionStorePathOf,
  actionsModuleSourceOf,
  camelOf,
  hasPluginModule,
  pascalOf,
  pluginModuleSourceOf,
  pluginsWithModule,
} from "../src/server/domain/generatedModules.ts"

const readMr: OperationInfo = {
  id: "gitlab.read_merge_request",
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

const folder = mkdtempSync(join(tmpdir(), "T-generated-modules-"))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

/** What `callFunction` of the stub runtime was called with. */
const calls: Array<ReadonlyArray<unknown>> = []
;(globalThis as { __daiveCalls?: typeof calls }).__daiveCalls = calls

const STUB = join(folder, "runtime.mjs")
writeFileSync(
  STUB,
  `export const callFunction = async (...args) => { globalThis.__daiveCalls.push(args); return { ok: true } }\n`,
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
    expect(pluginsWithModule([postReview, create, readMr])).toEqual(["gitlab", "tracker"])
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

describe("daive:<plugin>", () => {
  it("gives each function of the plugin, typed, calling it by its own name", async () => {
    const source = pluginModuleSourceOf("gitlab", "GitLab", [readMr, postReview, create])
    expect(source).toContain("export const readMergeRequest = (")
    expect(source).toContain("export const postReview = (")
    expect(source).not.toContain("tracker")
    // The inputs and outputs are typed from the specs, an optional output may be null.
    expect(source).toContain("readonly summary: string")
    expect(source).toContain("readonly draft?: boolean")
    expect(source).toContain("readonly posted: number")
    expect(source).toContain("readonly url?: string | null")
    // A read with no required input takes none.
    expect(source).toContain(
      "readMergeRequest = (\n  target: string | __TargetRef | null,\n  input: {\n} = {},",
    )
    const loaded = await load("gitlab", source)
    calls.length = 0
    await (loaded.postReview as (t: unknown, i: unknown) => Promise<unknown>)("team/api!42", {
      summary: "Fine.",
    })
    await (loaded.readMergeRequest as (t: unknown) => Promise<unknown>)(null)
    expect(calls).toEqual([
      ["gitlab.post_review", "team/api!42", { summary: "Fine." }],
      ["gitlab.read_merge_request", null, {}],
    ])
  })

  it("says in its doc that a write asks me first, how it stops asking, and that outside text is data", () => {
    const source = pluginModuleSourceOf("gitlab", "GitLab", [readMr, postReview])
    const docOf = (name: string) => {
      const at = source.indexOf(`export const ${name} =`)
      return source.slice(source.lastIndexOf("/**", at), at)
    }
    expect(docOf("postReview")).toContain("Post a review")
    expect(docOf("postReview")).toContain("It writes: each call asks me first")
    expect(docOf("postReview")).toContain("`writes` of script.json (`gitlab.post_review`)")
    expect(docOf("postReview")).not.toContain("written by others")
    expect(docOf("readMergeRequest")).toContain("Reads the merge request")
    expect(docOf("readMergeRequest")).not.toContain("It writes")
    expect(docOf("readMergeRequest")).toContain("written by others")
    expect(docOf("readMergeRequest")).toContain("@param target")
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
    const source = pluginModuleSourceOf("gitlab", "GitLab", [resolve, list])
    // The core fills a default: the call may leave it out, and needs no input when all have one.
    expect(source).toContain("  readonly discussion: string\n  readonly resolved?: boolean\n}")
    expect(source).toContain(
      "  input: {\n  /** Unresolved only */\n  readonly unresolved?: boolean\n} = {},",
    )
    expect(source).not.toContain("gitlab.function.")
  })

  it("takes no target for a targetless function, and renames a reserved word on export", async () => {
    const source = pluginModuleSourceOf("tracker", "Tracker", [create])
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
    const source = pluginModuleSourceOf("gitlab", "GitLab", [postReview, twin])
    expect(source.match(/export const postReview =/g)?.length).toBe(1)
    expect(source).not.toContain("gitlab.post__review")
  })

  it("is an empty module for a plugin with no function", async () => {
    const loaded = await load("empty", pluginModuleSourceOf("gitlab", "GitLab", []))
    expect(Object.keys(loaded)).toEqual([])
  })
})
