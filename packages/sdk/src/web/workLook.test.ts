import { assert, describe, it } from "@effect/vitest"
import {
  CircleDashed,
  CirclePause,
  CircleSlash,
  ClipboardList,
  Hourglass,
  MessageCircleQuestionMark,
  TimerReset,
} from "lucide-react"
import {
  type RunStatus,
  type SessionStatusLook,
  sessionWorkState,
  type WorkState,
} from "../contracts/index.ts"
import type { LucideIcon } from "../ui/index.ts"
import { VERDICT_LOOK } from "./runLook.ts"
import { runMarkOf, sessionDotOf, sessionMarkOf, WORK_LOOK } from "./workLook.ts"

describe("WORK_LOOK", () => {
  it("gives each state its tone, as the table of the shared pieces has it", () => {
    const tones: ReadonlyArray<readonly [WorkState, string]> = [
      ["held", "neutral"],
      ["working", "working"],
      ["needsMe", "waiting"],
      ["waiting", "neutral"],
      ["done", "success"],
      ["failed", "danger"],
      ["stopped", "warning"],
    ]
    for (const [state, tone] of tones) assert.strictEqual(WORK_LOOK[state].tone, tone, state)
  })

  it("never gives two states the same icon or the same word", () => {
    const looks = Object.values(WORK_LOOK)
    assert.strictEqual(new Set(looks.map((look) => look.icon)).size, looks.length)
    assert.strictEqual(new Set(looks.map((look) => JSON.stringify(look.label))).size, looks.length)
  })
})

describe("sessionMarkOf", () => {
  it("says New, Parked and Paused in its own words and icons, in its state's tone", () => {
    assert.deepStrictEqual(sessionMarkOf("new", null), {
      state: "held",
      word: { key: "core.work.session.new" },
      icon: CircleDashed,
    })
    assert.deepStrictEqual(sessionMarkOf("parked", null), {
      state: "needsMe",
      word: { key: "core.work.session.parked" },
      icon: Hourglass,
    })
    assert.deepStrictEqual(sessionMarkOf("paused", null), {
      state: "waiting",
      word: { key: "core.work.session.paused" },
      icon: TimerReset,
    })
  })

  it("shows what a waiting session waits on by its icon", () => {
    assert.deepStrictEqual(sessionMarkOf("waiting", { kind: "plan" }), {
      state: "needsMe",
      icon: ClipboardList,
    })
    assert.deepStrictEqual(sessionMarkOf("waiting", { kind: "question", subject: "Which?" }), {
      state: "needsMe",
      icon: MessageCircleQuestionMark,
    })
    assert.deepStrictEqual(sessionMarkOf("waiting", null), { state: "needsMe" })
  })

  it("keeps its state for every look", () => {
    const looks: ReadonlyArray<SessionStatusLook> = [
      "new",
      "running",
      "waiting",
      "parked",
      "paused",
      "asleep",
      "idle",
      "failed",
      "interrupted",
      "stopped",
    ]
    for (const look of looks)
      assert.strictEqual(sessionMarkOf(look, null).state, sessionWorkState(look))
  })
})

describe("runMarkOf", () => {
  it("gives a run and a session that work the same mark", () => {
    assert.deepStrictEqual(runMarkOf({ status: "running" }), sessionMarkOf("running", null))
    assert.deepStrictEqual(runMarkOf({ status: "running" }), { state: "working" })
  })

  it("says Preparing, and Abandoning while it abandons, in its state", () => {
    assert.deepStrictEqual(runMarkOf({ status: "preparing" }), {
      state: "working",
      word: { key: "core.run.status.preparing" },
    })
    assert.deepStrictEqual(runMarkOf({ status: "waiting", abandoning: true }), {
      state: "needsMe",
      word: { key: "core.run.abandoning" },
    })
  })

  it("is held while queued, and waits on the world rather than on me", () => {
    assert.deepStrictEqual(runMarkOf({ status: "queued" }), { state: "held" })
    assert.deepStrictEqual(runMarkOf({ status: "waiting", waitingForMe: false }), {
      state: "waiting",
    })
    assert.deepStrictEqual(runMarkOf({ status: "waiting", waitingForMe: true }), {
      state: "needsMe",
    })
  })

  it("is stopped when cancelled or cut, and waits when I paused it", () => {
    const stopped: ReadonlyArray<readonly [RunStatus, LucideIcon]> = [
      ["cancelled", CircleSlash],
      ["interrupted", CirclePause],
    ]
    for (const [status, icon] of stopped) {
      assert.deepStrictEqual(runMarkOf({ status }), { state: "stopped", icon }, status)
    }
    assert.deepStrictEqual(runMarkOf({ status: "interrupted", paused: true }), {
      state: "waiting",
      word: { key: "core.run.paused" },
      icon: CirclePause,
    })
  })
})

describe("sessionDotOf", () => {
  const of = (
    status: "idle" | "running" | "waiting" | "failed" | "interrupted",
    more: Partial<Parameters<typeof sessionDotOf>[0]> = {},
  ) => sessionDotOf({ status, pending: [], started: true, ...more })

  it("gives a session's dot the tone of its state, as every other mark has it", () => {
    assert.deepStrictEqual(of("interrupted"), { tone: "warning", pulse: false })
    assert.deepStrictEqual(of("running"), { tone: "working", pulse: true })
    assert.deepStrictEqual(of("failed"), { tone: "danger", pulse: false })
    assert.deepStrictEqual(of("idle"), { tone: "success", pulse: false })
    assert.deepStrictEqual(of("idle", { started: false }), { tone: "neutral", pulse: false })
  })

  it("tells a turn paused for Claude's limit as waiting, without a pulse", () => {
    assert.deepStrictEqual(
      of("running", { pause: { window: "session", model: null, since: 0, until: 1, refusals: 0 } }),
      { tone: WORK_LOOK.waiting.tone, pulse: false },
    )
  })
})

describe("VERDICT_LOOK", () => {
  it("tells a blocked verdict in the tone of what waits for me", () => {
    assert.deepStrictEqual(
      [VERDICT_LOOK.ok.tone, VERDICT_LOOK.blocked.tone, VERDICT_LOOK.failed.tone],
      ["success", "waiting", "danger"],
    )
  })
})
