import { Effect, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { type SessionCall, sessionTool, toolNameOf } from "./index.ts"

const parameters = Schema.Struct({ name: Schema.String })

describe("a session tool", () => {
  it("reads the session that called it, its arguments decoded", () => {
    const tool = sessionTool({
      name: "greet",
      description: "Greets.",
      parameters,
      handler: (args, call) => Effect.succeed(`${args.name} from ${call.session.id}`),
    })
    const call = { caller: "Session", session: { id: "s1" } } as unknown as SessionCall
    expect(Effect.runSync(tool.handler({ name: "Ada" }, call))).toBe("Ada from s1")
  })

  it("is named after its plugin, as a session's spec names it", () => {
    expect(toolNameOf("my-plugin", "greet")).toBe("my_plugin_greet")
  })
})
