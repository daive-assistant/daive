import {
  type KindWait,
  literal,
  ME_GRANT,
  type Run,
  type RunStatus,
  type Wait,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { entersNotice, noticeOf } from "../../../src/server/runs/domain/notices.ts"
import {
  childWaitOf,
  drawnOutputOf,
  failedWith,
  followingSessions,
  INDEX_LIMIT,
  indexLineOf,
  indexOf,
  matches,
  moved,
  nextStepOf,
  repairedHold,
  sameList,
  scrubbedRun,
  summaryOf,
  waitsForMe,
  withChildWait,
  withHold,
  withWaits,
  writeFailedLineOf,
  writeLineOf,
} from "../../../src/server/runs/domain/runRecord.ts"

const SECRET_TEXT = "the person's own words"

/** A run of `status`, with text in every field that may hold some. */
const runOf = (status: RunStatus, patch: Partial<Run> = {}): Run => ({
  id: "run-1",
  subject: { kind: "acme", name: "fix-ci" },
  digest: "digest",
  label: literal(SECRET_TEXT),
  targets: { mr: [{ kind: "forge.merge_request", id: "1:42", label: "team/api!42" }] },
  placement: {
    workspace: "ws-1",
    checkout: { _tag: "Isolated", name: "fix-ci", branch: "fix/ci", base: "main" },
    path: "/w/api",
  },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  base: null,
  changed: null,
  sessions: ["session-1"],
  status,
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: { verdict: "ok", summary: SECRET_TEXT, url: null },
  produced: [{ kind: "forge.merge_request", id: "1:43", label: "team/api!43" }],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  checked: null,
  now: null,
  createdAt: 1,
  startedAt: status === "queued" || status === "preparing" ? null : 2,
  endedAt: null,
  updatedAt: 3,
  grant: ME_GRANT,
  request: {
    subject: { kind: "acme", name: "fix-ci" },
    targets: {},
    inputs: { note: SECRET_TEXT },
    workspace: "ws-1",
    seen: "",
  },
  inputs: [{ name: "note", value: SECRET_TEXT, source: "typed", trust: "own" }],
  outputs: { summary: SECRET_TEXT },
  fromParent: null,
  page: null,
  checks: null,
  outputForm: null,
  declared: null,
  ...patch,
})

const wait = (id: string): Wait => ({
  _tag: "Session",
  id,
  since: 5,
  session: "session-1",
  request: "r1",
})

/** A wait of the run's kind. */
const kindWait = (id: string, forMe: boolean, patch: Partial<KindWait> = {}): KindWait => ({
  _tag: "Kind",
  id,
  since: 5,
  reason: literal(`waits on ${id}`),
  forMe,
  until: null,
  ...patch,
})

describe("moved", () => {
  it("follows the status machine: times and waiting-for-me come with the move", () => {
    const started = moved(runOf("preparing"), "running", 10)
    assert.strictEqual(started.status, "running")
    assert.strictEqual(started.startedAt, 10)
    // Started once: running again keeps when it first started.
    assert.strictEqual(moved(runOf("interrupted"), "running", 50).startedAt, 2)
    const ended = moved(started, "succeeded", 20)
    assert.deepStrictEqual([ended.status, ended.endedAt, ended.updatedAt], ["succeeded", 20, 20])
    assert.isTrue(moved(started, "waiting", 30).waitingForMe)
    assert.isTrue(moved(started, "failed", 30).waitingForMe)
    // Resumed: running again, no end any more.
    const resumed = moved(moved(started, "failed", 30), "running", 40)
    assert.deepStrictEqual([resumed.endedAt, resumed.waitingForMe], [null, false])
  })

  it("leaves a run as it is on a move the machine forbids, what came with it too", () => {
    const cancelled = moved(runOf("running"), "cancelled", 10)
    assert.strictEqual(moved(cancelled, "running", 20), cancelled)
    const failed = failedWith(cancelled, literal("too late"), 30)
    assert.strictEqual(failed, cancelled)
    assert.isNull(failed.error)
  })

  it("applies what comes with it when the status stays", () => {
    const running = runOf("running")
    const placed = moved(running, "running", 10, { exit: { code: 0, signal: null } })
    assert.deepStrictEqual(placed.exit, { code: 0, signal: null })
    assert.strictEqual(placed.updatedAt, running.updatedAt)
  })
})

describe("pause and abandon", () => {
  it("a pause is interrupted, not waiting for me nor told, and gone once it runs again", () => {
    const paused = moved(runOf("waiting"), "interrupted", 10, { waits: [], paused: true })
    assert.deepStrictEqual([paused.paused, paused.waitingForMe], [true, false])
    assert.isNull(noticeOf(paused))
    const cut = moved(runOf("running"), "interrupted", 10)
    assert.deepStrictEqual([cut.paused, cut.waitingForMe], [false, true])
    assert.strictEqual(noticeOf(cut)?.kind, "run.interrupted")
    assert.isFalse(moved(paused, "running", 20).paused)
  })

  it("abandoning holds while it runs or waits, and goes when it ends", () => {
    const failed = moved(runOf("running"), "failed", 10)
    const abandoning = moved(failed, "running", 20, { abandoning: true })
    assert.deepStrictEqual(
      [abandoning.status, abandoning.abandoning, abandoning.endedAt],
      ["running", true, null],
    )
    const asking = withWaits(abandoning, [kindWait("form", true)], 30)
    assert.deepStrictEqual([asking.status, asking.abandoning], ["waiting", true])
    const ended = moved(asking, "cancelled", 40)
    assert.deepStrictEqual([ended.status, ended.abandoning], ["cancelled", false])
    // Abandoning a run that runs already: the same status, a new time.
    const running = runOf("running")
    assert.strictEqual(moved(running, "running", 50, { abandoning: true }).updatedAt, 50)
  })
})

describe("failedWith", () => {
  it("fails a run under way with its error", () => {
    const failed = failedWith(runOf("running"), literal("boom"), 10)
    assert.deepStrictEqual(
      [failed.status, failed.error, failed.endedAt],
      ["failed", literal("boom"), 10],
    )
  })
})

describe("withWaits", () => {
  it("waits while a wait is open, runs again when none is left", () => {
    const waiting = withWaits(runOf("running"), [wait("w1")], 10)
    assert.deepStrictEqual([waiting.status, waiting.waitingForMe], ["waiting", true])
    assert.strictEqual(withWaits(waiting, [wait("w1")], 20), waiting)
    const back = withWaits(waiting, [], 30)
    assert.deepStrictEqual([back.status, back.waitingForMe, back.waits], ["running", false, []])
  })

  it("waits for me only on a wait for me: a kind's wait says whether it is", () => {
    const delay = withWaits(runOf("running"), [kindWait("delay", false, { until: 99 })], 10)
    assert.deepStrictEqual([delay.status, delay.waitingForMe], ["waiting", false])
    const form = withWaits(delay, [...delay.waits, kindWait("form", true)], 20)
    assert.deepStrictEqual([form.status, form.waitingForMe, form.updatedAt], ["waiting", true, 20])
    const done = withWaits(form, delay.waits, 30)
    assert.deepStrictEqual([done.status, done.waitingForMe], ["waiting", false])
    assert.deepStrictEqual(withWaits(done, [], 40).status, "running")
  })

  it("sees a kind's wait replaced under the same id", () => {
    const waiting = withWaits(runOf("running"), [kindWait("step", false)], 10)
    assert.strictEqual(withWaits(waiting, [kindWait("step", false)], 20), waiting)
    const mine = withWaits(waiting, [kindWait("step", true)], 20)
    assert.deepStrictEqual([mine.waitingForMe, mine.updatedAt], [true, 20])
    const said = withWaits(waiting, [kindWait("step", false, { reason: literal("other") })], 30)
    assert.strictEqual(said.updatedAt, 30)
  })

  it("keeps the status of a run that is not live", () => {
    const failed = withWaits(runOf("failed"), [wait("w1")], 10)
    assert.strictEqual(failed.status, "failed")
    assert.strictEqual(failed.waits.length, 1)
  })
})

describe("waitsForMe", () => {
  it("is waiting, or failed or interrupted until dismissed", () => {
    assert.isTrue(waitsForMe("waiting", [], true))
    assert.isTrue(waitsForMe("failed", [], false))
    assert.isFalse(waitsForMe("failed", [], true))
    assert.isTrue(waitsForMe("interrupted", [], false))
    assert.isFalse(waitsForMe("interrupted", [], true))
    for (const status of ["queued", "preparing", "running", "succeeded", "cancelled"] as const) {
      assert.isFalse(waitsForMe(status, [], false), status)
    }
  })

  it("is waiting on a session's request, a reply or a kind's wait for me", () => {
    const reply: Wait = {
      _tag: "Reply",
      id: "reply:s",
      since: 1,
      session: "s",
      reason: literal("r"),
    }
    assert.isTrue(waitsForMe("waiting", [wait("w1")], false))
    assert.isTrue(waitsForMe("waiting", [reply], false))
    assert.isTrue(waitsForMe("waiting", [kindWait("a", false), kindWait("b", true)], false))
    assert.isFalse(waitsForMe("waiting", [kindWait("a", false)], false))
    // Failed or interrupted stays for me whatever it waited on.
    assert.isTrue(waitsForMe("interrupted", [kindWait("a", false)], false))
  })
})

describe("noticeOf", () => {
  it("says nothing of a run that waits on nothing of mine", () => {
    const delay = withWaits(runOf("running"), [kindWait("delay", false)], 10)
    assert.isNull(noticeOf(delay))
    const form = withWaits(runOf("running"), [kindWait("form", true)], 10)
    assert.deepStrictEqual(
      [noticeOf(form)?.kind, noticeOf(form)?.level, noticeOf(form)?.key],
      ["run.waiting", "attention", "run:run-1"],
    )
  })

  it("says nothing of a run that led me to a page and succeeded, but tells its failure", () => {
    const page = "/p/editor?folder=%2Fapi"
    assert.isNull(noticeOf(runOf("succeeded", { page })))
    assert.strictEqual(noticeOf(runOf("failed", { page }))?.kind, "run.failed")
    assert.strictEqual(noticeOf(runOf("succeeded"))?.kind, "run.succeeded")
  })

  it("says nothing of a dry run a rule launched on its own once it ends; mine tells me", () => {
    const by = { _tag: "Rule", rule: "core/r-1", event: "e", depth: 1 } as const
    const dry = { launchedBy: by, grant: { ...runOf("succeeded").grant, shadow: true } }
    assert.isNull(noticeOf(runOf("succeeded", dry)))
    assert.isNull(noticeOf(runOf("failed", dry)))
    const released = { ...dry, launchedBy: { ...by, released: true } }
    assert.strictEqual(noticeOf(runOf("succeeded", released))?.kind, "run.succeeded")
    const mine = { grant: dry.grant }
    assert.strictEqual(noticeOf(runOf("succeeded", mine))?.kind, "run.succeeded")
  })

  it("tells of a run a scheduled rule launched alone only its failure and its wait for me", () => {
    const by = { _tag: "Rule", rule: "core/daily", event: "e", depth: 1, scheduled: true } as const
    const alone = {
      launchedBy: by,
      grant: { ...runOf("succeeded").grant, behind: "rule" as const },
    }
    assert.isNull(noticeOf(runOf("succeeded", alone)))
    // Cut by a restart, it waits for me to resume it: told.
    const cut = moved(runOf("running", alone), "interrupted", 10)
    assert.strictEqual(noticeOf(cut)?.kind, "run.interrupted")
    assert.strictEqual(noticeOf(runOf("failed", alone))?.kind, "run.failed")
    const form = withWaits(runOf("running", alone), [kindWait("form", true)], 10)
    assert.strictEqual(noticeOf(form)?.kind, "run.waiting")
    // Released to me, or of a rule on events: as any run.
    const released = { ...alone, launchedBy: { ...by, released: true } }
    assert.strictEqual(noticeOf(runOf("succeeded", released))?.kind, "run.succeeded")
    const { scheduled: _, ...onEvents } = by
    const ofEvents = { ...alone, launchedBy: onEvents }
    assert.strictEqual(noticeOf(runOf("succeeded", ofEvents))?.kind, "run.succeeded")
  })

  it("tells of a run a quiet rule launched only what waits for me or fails, released or not", () => {
    const by = { _tag: "Rule", rule: "acme/w-1", event: "e", depth: 1, quiet: true } as const
    for (const launchedBy of [by, { ...by, released: true }]) {
      const quiet = { launchedBy }
      assert.isNull(noticeOf(runOf("succeeded", quiet)))
      assert.strictEqual(noticeOf(runOf("failed", quiet))?.kind, "run.failed")
      const cut = moved(runOf("running", quiet), "interrupted", 10)
      assert.strictEqual(noticeOf(cut)?.kind, "run.interrupted")
      const form = withWaits(runOf("running", quiet), [kindWait("form", true)], 10)
      assert.strictEqual(noticeOf(form)?.kind, "run.waiting")
    }
  })

  it("says that a run gave its output, never what it is", () => {
    const outputForm = { form: { form: "text" as const }, specs: [], version: null }
    const notice = noticeOf(
      runOf("succeeded", { outputForm, outputs: { text: "What the run wrote back" } }),
    )
    assert.strictEqual(notice?.kind, "run.succeeded")
    assert.deepInclude(notice?.title, { key: "core.run.noticeOutput" })
    assert.notInclude(JSON.stringify(notice), "wrote back")
  })

  it("is due when a run enters its status, or when a waiting run starts waiting for me", () => {
    const running = runOf("running")
    const delay = withWaits(running, [kindWait("delay", false)], 10)
    const form = withWaits(delay, [...delay.waits, kindWait("form", true)], 20)
    assert.isTrue(entersNotice(undefined, running))
    assert.isTrue(entersNotice(running, delay))
    assert.isTrue(entersNotice(delay, form))
    assert.isFalse(entersNotice(form, withWaits(form, [kindWait("form", true)], 30)))
    assert.isFalse(entersNotice(form, { ...form, updatedAt: 40 }))
  })
})

describe("child runs", () => {
  const child = (status: RunStatus, waits: ReadonlyArray<Wait>) =>
    runOf(status, {
      id: "run-2",
      label: literal("review"),
      parent: "run-1",
      launchedBy: { _tag: "Run", run: "run-1", step: "review#1" },
      waits,
    })

  it("never waits for me itself, nor is failed in what waits for me", () => {
    const form = withWaits(child("running", []), [kindWait("form", true)], 10)
    assert.deepStrictEqual([form.status, form.waitingForMe], ["waiting", false])
    assert.isFalse(moved(child("running", []), "failed", 20).waitingForMe)
    assert.isNull(noticeOf(moved(child("running", []), "failed", 20)))
    assert.isNull(noticeOf(form))
  })

  it("puts its wait for me on its parent, since its oldest, and takes it away", () => {
    assert.isNull(childWaitOf(child("waiting", [kindWait("delay", false)])))
    assert.isNull(childWaitOf(child("running", [])))
    const waiting = child("waiting", [
      kindWait("delay", false),
      { ...kindWait("form", true), since: 7 },
    ])
    assert.deepStrictEqual(childWaitOf(waiting), {
      _tag: "Child",
      id: "child:run-2",
      since: 7,
      run: "run-2",
      reason: { key: "core.run.childWaits", params: { action: literal("review") } },
    })
    const parent = withChildWait(runOf("running"), waiting, 10)
    assert.deepStrictEqual(
      [parent.status, parent.waitingForMe, parent.waits.map((it) => it.id)],
      ["waiting", true, ["child:run-2"]],
    )
    assert.strictEqual(withChildWait(parent, waiting, 20), parent)
    const back = withChildWait(parent, child("running", []), 30)
    assert.deepStrictEqual([back.status, back.waitingForMe, back.waits], ["running", false, []])
    // A parent that is not live takes none.
    const ended = runOf("succeeded")
    assert.strictEqual(withChildWait(ended, waiting, 40), ended)
  })

  it("lists the children of a run", () => {
    const filter = { parent: "run-1", limit: 10 }
    assert.isTrue(matches(filter, summaryOf(child("running", []))))
    assert.isFalse(matches(filter, summaryOf(runOf("running"))))
  })
})

describe("indexLineOf", () => {
  it("keeps ids, refs, states and times, never text", () => {
    const line = indexLineOf(runOf("succeeded"))
    assert.deepStrictEqual(line, {
      id: "run-1",
      subject: { kind: "acme", name: "fix-ci" },
      targets: [{ kind: "forge.merge_request", id: "1:42" }],
      workspace: "ws-1",
      branch: "fix/ci",
      launchedBy: { _tag: "Me" },
      parent: null,
      status: "succeeded",
      produced: [{ kind: "forge.merge_request", id: "1:43" }],
      at: 3,
    })
    assert.notInclude(JSON.stringify(line), SECRET_TEXT)
    assert.notInclude(JSON.stringify(line), "team/api!42")
  })
})

describe("drawnOutputOf", () => {
  const launchable = {
    outputs: [{ name: "summary", type: "markdown", label: literal("Summary") }],
    output: { form: "text" },
  } as unknown as Parameters<typeof drawnOutputOf>[0]
  const given = { summary: "Done." }

  it("keeps the form and the specs as they are", () => {
    assert.deepStrictEqual(drawnOutputOf(launchable, given), {
      form: { form: "text" },
      specs: launchable?.outputs ?? [],
      version: null,
    })
    assert.isNull(drawnOutputOf(undefined, given))
    assert.isNull(
      drawnOutputOf({ outputs: [] } as unknown as Parameters<typeof drawnOutputOf>[0], given),
    )
  })

  it("draws nothing for a run that gave none of its outputs back", () => {
    assert.isNull(drawnOutputOf(launchable, {}))
    assert.isNull(drawnOutputOf(launchable, { summary: null, other: "x" }))
  })
})

describe("nextStepOf", () => {
  const child = (parent: string, step: string) => ({
    parent,
    launchedBy: { _tag: "Run" as const, run: parent, step },
  })

  it("counts from the run's children of that prefix, whatever happened since", () => {
    const runs = [
      child("run-1", "review#1"),
      child("run-1", "review#3"),
      child("run-1", "fix#7"),
      child("run-1", "check"),
      child("run-2", "review#9"),
      { parent: null, launchedBy: { _tag: "Me" as const } },
    ]
    assert.strictEqual(nextStepOf(runs, "run-1", "review"), "review#4")
    assert.strictEqual(nextStepOf(runs, "run-1", "fix"), "fix#8")
    assert.strictEqual(nextStepOf(runs, "run-1", "other"), "other#1")
    // A launch under way takes its number before its run is kept.
    assert.strictEqual(nextStepOf(runs, "run-1", "review", ["review#4"]), "review#5")
  })
})

describe("followingSessions", () => {
  it("never unmarks a run that read outside text, whatever its sessions say", () => {
    const marked = runOf("running", { readOutside: true, waits: [] })
    const after = followingSessions(marked, [], false, 50)
    assert.isTrue(after.readOutside)
    const plain = runOf("running", { readOutside: false, waits: [] })
    assert.isTrue(followingSessions(plain, [], true, 50).readOutside)
    assert.isFalse(followingSessions(plain, [], false, 50).readOutside)
  })

  it("waits on a paused session without asking me, moves with its time, and goes on after it", () => {
    const limit = (until: number) =>
      ({ _tag: "Limit", id: "limit:s1", since: 10, session: "s1", until }) as const
    const kind = {
      _tag: "Kind",
      id: "k",
      since: 1,
      reason: literal("Later"),
      forMe: false,
      until: null,
    } as const
    const running = runOf("running", { waits: [], waitingForMe: false })
    const paused = followingSessions(running, [limit(100)], false, 20)
    assert.deepStrictEqual([paused.status, paused.waitingForMe], ["waiting", false])
    assert.isFalse(waitsForMe("waiting", paused.waits, false))
    // Refused again, its time moves: the wait is replaced.
    const later = followingSessions(paused, [limit(200)], false, 30)
    assert.deepStrictEqual(later.waits, [limit(200)])
    assert.strictEqual(followingSessions(later, [limit(200)], false, 40), later)
    // Resumed: the wait goes, a kind's own stays.
    const withKind = { ...later, waits: [limit(200), kind] }
    assert.deepStrictEqual(followingSessions(withKind, [], false, 50).waits, [kind])
    assert.strictEqual(followingSessions(later, [], false, 50).status, "running")
  })
})

describe("summaryOf", () => {
  it("keeps the list fields of a run, none of what only its page reads", () => {
    const summary = summaryOf(runOf("succeeded", { page: "/somewhere" }))
    for (const field of [
      "request",
      "inputs",
      "outputs",
      "outputForm",
      "fromParent",
      "page",
      "grant",
    ]) {
      assert.notProperty(summary, field)
    }
    assert.strictEqual(summary.id, "run-1")
    assert.notInclude(JSON.stringify({ ...summary, label: null, result: null }), SECRET_TEXT)
  })

  it("keeps the line of what the run does now", () => {
    const now = { literal: "Round 7 · 3 failed" }
    assert.deepStrictEqual(summaryOf(runOf("running", { now })).now, now)
    assert.strictEqual(summaryOf(runOf("running")).now, null)
  })
})

describe("sameList", () => {
  it("tells two states of a run apart, though both are of the same millisecond", () => {
    const run = runOf("running")
    assert.isTrue(sameList([summaryOf(run)], [summaryOf(run)]))
    assert.isFalse(sameList([summaryOf(run)], [summaryOf({ ...run, status: "succeeded" })]))
    assert.isFalse(sameList([summaryOf(run)], []))
    assert.isFalse(sameList([summaryOf(run)], [summaryOf({ ...run, id: "run-2" })]))
  })
})

describe("the line a write leaves in the log", () => {
  it("says the function, its target and who said yes, on one line whatever the label holds", () => {
    const on = (label: string) => ({ kind: "forge.mr", id: "1", label })
    assert.strictEqual(
      writeLineOf("forge.post", on("team/api!42"), true),
      "write forge.post on team/api!42: approved beforehand\n",
    )
    assert.strictEqual(
      writeLineOf("forge.post", on("a\nsession s-1\u0000\r\n"), false),
      "write forge.post on a session s-1: confirmed\n",
    )
    assert.strictEqual(writeLineOf("forge.create", null, false), "write forge.create: confirmed\n")
    // When its call then fails, one more line says so, the write named the same way.
    assert.strictEqual(
      writeFailedLineOf("forge.post", on("a\nsession s-1\u0000\r\n")),
      "write forge.post on a session s-1: failed\n",
    )
    assert.strictEqual(writeFailedLineOf("forge.create", null), "write forge.create: failed\n")
    assert.strictEqual(
      writeLineOf("forge.post", on("é".repeat(300)), false),
      `write forge.post on ${"é".repeat(200)}…: confirmed\n`,
    )
  })
})

describe("a queued run", () => {
  const hold = {
    since: 1,
    rank: 1,
    notBefore: null,
    approval: false,
    tries: 0,
    note: null,
    changes: [],
  }

  it("waits for me while it waits for my go-ahead, and says so", () => {
    const queued = runOf("queued", { hold })
    assert.isFalse(queued.waitingForMe)
    const asks = withHold(queued, { ...hold, approval: true }, 10)
    assert.isTrue(asks.waitingForMe)
    assert.isTrue(entersNotice(queued, asks))
    assert.strictEqual(noticeOf(asks)?.kind, "run.waiting")
    // In its turn, it tells nothing.
    assert.isNull(noticeOf(queued))
    // A step never waits for me itself.
    const step = runOf("queued", { parent: "run-0", hold })
    assert.isFalse(withHold(step, { ...hold, approval: true }, 10).waitingForMe)
  })

  it("drops what I wanted of it once it leaves the queue", () => {
    const queued = runOf("queued", { hold: { ...hold, approval: true }, waitingForMe: true })
    const started = moved(queued, "preparing", 10)
    assert.deepStrictEqual([started.hold, started.waitingForMe], [null, false])
    assert.isNull(moved(queued, "cancelled", 10).hold)
  })

  it("kept with no hold waits for its turn by its creation; any other is as it was", () => {
    const old = runOf("queued", { createdAt: 42 })
    assert.deepStrictEqual(repairedHold(old).hold, { ...hold, since: 42, rank: 42 })
    const running = runOf("running")
    assert.strictEqual(repairedHold(running), running)
  })

  it("keeps the values of what changed in its plan scrubbed, and cut", () => {
    const long = "x".repeat(100)
    const changed = runOf("queued", {
      hold: {
        ...hold,
        approval: true,
        note: literal(`about ${SECRET_TEXT}`),
        changes: [{ what: "note", before: SECRET_TEXT, after: long }],
      },
    })
    const kept = scrubbedRun(undefined, changed, (text) => text.replaceAll(SECRET_TEXT, "***"))
    assert.deepStrictEqual(kept.hold?.note, literal("about ***"))
    assert.deepStrictEqual(kept.hold?.changes, [
      { what: "note", before: "***", after: `${"x".repeat(59)}…` },
    ])
  })

  it("cuts a note from outside to 200 characters, once scrubbed; a key stays as it is", () => {
    // The secret straddles the cut: scrubbed first, no piece of it is left.
    const said = `${"y".repeat(190)}${SECRET_TEXT}${"z".repeat(300)}`
    const outside = runOf("queued", { hold: { ...hold, tries: 1, note: literal(said) } })
    const kept = scrubbedRun(undefined, outside, (text) => text.replaceAll(SECRET_TEXT, "***"))
    const note = kept.hold?.note
    assert.deepStrictEqual(note, literal(`${"y".repeat(190)}***${"z".repeat(6)}…`))
    const keyed = { key: "core.queue.planChanged" }
    const mine = runOf("queued", { hold: { ...hold, approval: true, note: keyed } })
    assert.deepStrictEqual(scrubbedRun(undefined, mine, (text) => text).hold?.note, keyed)
  })
})

describe("the index", () => {
  it("keeps every run that has not ended, then the newest ended", () => {
    const ended = Array.from({ length: INDEX_LIMIT }, (_, i) =>
      runOf("succeeded", { id: `ended-${i}`, createdAt: 1_000 + i }),
    )
    const queued = runOf("queued", { id: "queued", createdAt: 1 })
    const lines = indexOf([...ended, queued])
    assert.strictEqual(lines.length, INDEX_LIMIT)
    assert.isTrue(lines.some((line) => line.id === "queued"))
    // The oldest ended made room.
    assert.isFalse(lines.some((line) => line.id === "ended-0"))
  })
})
