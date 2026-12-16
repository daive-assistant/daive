import { assert, describe, it } from "@effect/vitest"
import { launchOf, launchOptionsOf, launchWorkspaceOf } from "./launchModel.ts"

const made = { permissionMode: "default", model: null, effort: null } as const

describe("launchOf", () => {
  it("starts from Claude Code's own options before my settings are read", () => {
    assert.deepStrictEqual(launchOf(null), {
      title: "",
      permissionMode: "default",
      model: "default",
      effort: null,
      message: "",
    })
  })

  it("starts from the defaults of my settings", () => {
    const launch = launchOf({
      permissionMode: "plan",
      model: "opus",
      effort: "high",
      parkAfterMinutes: 30,
    })
    assert.strictEqual(launch.permissionMode, "plan")
    assert.strictEqual(launch.model, "opus")
    assert.strictEqual(launch.effort, "high")
  })

  it("drops the effort of a model that takes none", () => {
    const launch = launchOf({
      permissionMode: "default",
      model: "haiku",
      effort: "high",
      parkAfterMinutes: 30,
    })
    assert.isNull(launch.effort)
  })
})

describe("launchOptionsOf", () => {
  it("changes nothing on a session made as asked", () => {
    assert.isNull(launchOptionsOf(launchOf(null), made))
  })

  it("sets only what the session was not made with", () => {
    const launch = { ...launchOf(null), permissionMode: "auto", model: "sonnet" } as const
    assert.deepStrictEqual(launchOptionsOf(launch, made), {
      permissionMode: "auto",
      model: "sonnet",
    })
  })

  it("asks no effort of a model that takes none", () => {
    const launch = { ...launchOf(null), model: "haiku", effort: "max" } as const
    assert.deepStrictEqual(launchOptionsOf(launch, { ...made, effort: "low" }), {
      model: "haiku",
      effort: null,
    })
  })
})

describe("launchWorkspaceOf", () => {
  const workspaces = [
    { id: "api", available: true },
    { id: "web", available: true },
    { id: "gone", available: false },
  ]

  it("starts on the workspace asked while it is available", () => {
    assert.strictEqual(launchWorkspaceOf("web", workspaces), "web")
    assert.isNull(launchWorkspaceOf("gone", workspaces))
  })

  it("starts on the only workspace available", () => {
    assert.strictEqual(launchWorkspaceOf(null, workspaces.slice(1)), "web")
    assert.isNull(launchWorkspaceOf(null, workspaces))
  })
})
