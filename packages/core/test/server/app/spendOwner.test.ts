import { literal, type Run, type Session } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { spendOwnerOf } from "../../../src/server/app/QuotaSpendLive.ts"

type Held = Pick<Session, "id" | "title" | "run" | "origin">

const session = (id: string, patch: Partial<Held> = {}): Held => ({
  id,
  title: `title of ${id}`,
  run: null,
  origin: null,
  ...patch,
})

/** A run with what the owner is read from; the rest of a run does not matter here. */
const run = (id: string, launchedBy: Run["launchedBy"], parent: string | null = null): Run =>
  ({ id, parent, launchedBy, label: literal(`label of ${id}`) }) as unknown as Run

const runsOf = (...all: ReadonlyArray<Run>) => new Map(all.map((one) => [one.id, one]))

describe("spendOwnerOf", () => {
  it("gives a session I hold alone to me, by its title", () => {
    expect(spendOwnerOf(session("s-1"), new Map(), new Map())).toEqual({
      _tag: "Mine",
      session: "s-1",
      title: "title of s-1",
    })
  })

  it("gives a session of a rule's run, a step included, to the rule, by its name", () => {
    const runs = runsOf(
      run("r-1", { _tag: "Rule", rule: "core/review", event: "e", depth: 1, name: "review-bot" }),
      run("r-2", { _tag: "Run", run: "r-1", step: "one" }, "r-1"),
    )
    expect(spendOwnerOf(session("s-1", { run: "r-2" }), runs, new Map())).toEqual({
      _tag: "Rule",
      rule: "core/review",
      label: literal("review-bot"),
    })
    const unnamed = runsOf(run("r-3", { _tag: "Rule", rule: "core/review", event: "e", depth: 1 }))
    expect(spendOwnerOf(session("s-2", { run: "r-3" }), unnamed, new Map())).toMatchObject({
      label: literal("review"),
    })
  })

  it("gives my launch to its run, a plugin's trigger to its plugin", () => {
    const runs = runsOf(
      run("r-1", { _tag: "Me" }),
      run("r-2", { _tag: "Trigger", trigger: "gitlab/new-mr" }),
    )
    expect(spendOwnerOf(session("s-1", { run: "r-1" }), runs, new Map())).toEqual({
      _tag: "MyRun",
      run: "r-1",
      label: literal("label of r-1"),
    })
    expect(spendOwnerOf(session("s-2", { run: "r-2" }), runs, new Map())).toEqual({
      _tag: "Plugin",
      plugin: "gitlab",
    })
  })

  it("gives a run a session launched to that session's owner", () => {
    const runs = runsOf(
      run("r-1", { _tag: "Session", session: "s-mine", toolUse: "call", by: "claude" }),
    )
    const sessions = new Map([["s-mine", session("s-mine")]])
    expect(spendOwnerOf(session("s-1", { run: "r-1" }), runs, sessions)).toEqual({
      _tag: "Mine",
      session: "s-mine",
      title: "title of s-mine",
    })
  })

  it("gives a session a plugin opened outside a run to that plugin", () => {
    const origin = { plugin: "agents", kind: "author" } as Session["origin"]
    expect(spendOwnerOf(session("s-1", { origin }), new Map(), new Map())).toEqual({
      _tag: "Plugin",
      plugin: "agents",
    })
  })
})
