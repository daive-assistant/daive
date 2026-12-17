import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { sessionToolsOf } from "../../../src/server/catalog/index.ts"
import type { RegisteredTool } from "../../../src/server/sessions/index.ts"

const registered = (
  owner: string,
  name: string,
  more: Partial<RegisteredTool["tool"]> = {},
): RegisteredTool => ({
  owner,
  name: `${owner}_${name}`,
  tool: {
    name,
    description: `Does ${name}.`,
    parameters: Schema.Struct({}),
    handler: () => {
      throw new Error("not called")
    },
    ...more,
  } as RegisteredTool["tool"],
})

describe("the session tools the catalog lists", () => {
  it("lists the tools that have a label or that an action may name, sorted by id", () => {
    const tools = sessionToolsOf(
      [
        registered("tools", "b", { offered: true }),
        registered("reviews", "a", { label: { literal: "A" }, writes: true }),
        registered("reviews", "hidden"),
      ],
      [],
    )
    expect(tools.map((one) => one.id)).toEqual(["reviews.a", "tools.b"])
    expect(tools[0]).toMatchObject({
      name: "reviews_a",
      plugin: "reviews",
      writes: true,
      offered: false,
    })
    expect(tools[1]).toMatchObject({ plugin: "tools", label: null, offered: true })
  })

  it("says which tools ask the person at every call, and only those", () => {
    const tools = sessionToolsOf(
      [
        registered("tools", "asks", {
          offered: true,
          confirm: {
            preview: () => {
              throw new Error("not called")
            },
          },
        } as never),
        registered("tools", "free", { offered: true }),
      ],
      [],
    )
    expect(tools.find((one) => one.id === "tools.asks")?.confirm).toBe(true)
    expect(tools.find((one) => one.id === "tools.free")).not.toHaveProperty("confirm")
  })

  it("leaves out the tools an operation derived", () => {
    const tools = sessionToolsOf(
      [
        registered("forge", "merge", { offered: true }),
        registered("tools", "kept", { offered: true }),
      ],
      ["forge.merge"],
    )
    expect(tools.map((one) => one.id)).toEqual(["tools.kept"])
  })
})
