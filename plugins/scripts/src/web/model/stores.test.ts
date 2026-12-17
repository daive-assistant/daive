// biome-ignore-all lint/suspicious/noTemplateCurlyInString: snippets are written in VS Code's syntax, `${1:name}`
import type { DeclaredStore } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { fieldTypeOf, kindNamed, localOf, sourcesOf, storeReadOf } from "./stores.ts"

const STORE: DeclaredStore = {
  plugin: "gitlab",
  kinds: [
    { kind: "gitlab.project", id: "number", fields: { path: "string" } },
    {
      kind: "gitlab.merge_request",
      id: "string",
      fields: {
        state: "string",
        draft: "boolean",
        labels: "string[]",
        project: { ref: "gitlab.project" },
      },
    },
    {
      kind: "gitlab.discussion",
      id: "string",
      fields: { mergeRequest: { ref: "gitlab.merge_request", owner: true }, resolved: "boolean" },
    },
    { kind: "gitlab.tag", id: "string", fields: {} },
    { kind: "gitlab.member", id: "string", fields: { project: { ref: "gitlab.project" } } },
  ],
  sources: [
    {
      source: "gitlab.synced",
      label: literal("Synced"),
      kinds: ["gitlab.merge_request", "gitlab.project"],
    },
    { source: "gitlab.projects", label: literal("Projects"), kinds: ["gitlab.project"] },
  ],
}

const kind = (local: string) => {
  const found = kindNamed(STORE, local)
  if (found === undefined) throw new Error(local)
  return found
}

describe("the stores of the functions panel", () => {
  it("names a kind and a field as the module does", () => {
    expect(localOf("gitlab.merge_request")).toBe("merge_request")
    expect(kindNamed(STORE, "nothing")).toBeUndefined()
    expect(Object.values(kind("merge_request").fields).map((field) => fieldTypeOf(field))).toEqual([
      "string",
      "boolean",
      "string[]",
      "→ project",
    ])
  })

  it("finds the sources that hold a kind, or the kind that owns it", () => {
    expect(sourcesOf(STORE, kind("project")).map((one) => one.source)).toEqual([
      "gitlab.synced",
      "gitlab.projects",
    ])
    expect(sourcesOf(STORE, kind("discussion")).map((one) => one.source)).toEqual(["gitlab.synced"])
    expect(sourcesOf(STORE, kind("tag"))).toEqual([])
  })

  it("writes the read a click inserts, narrowed by a text field first, a reference by its id", () => {
    expect(storeReadOf(STORE, kind("merge_request"))).toEqual({
      snippet: 'await store.merge_request.rows({ where: { ${1:state}: ${2:""} } })$0',
      example: 'await store.merge_request.rows({ where: { state: "" } })',
      imports: "store",
    })
    expect(storeReadOf(STORE, kind("discussion")).snippet).toBe(
      "await store.discussion.rows({ where: { ${1:resolved}: ${2:true} } })$0",
    )
    expect(storeReadOf(STORE, kind("member")).example).toBe(
      "await store.member.rows({ where: { project: 0 } })",
    )
    expect(storeReadOf(STORE, kind("tag")).snippet).toBe("await store.tag.rows()$0")
    expect(storeReadOf(STORE, kind("tag")).example).toBe("await store.tag.rows()")
  })
})
