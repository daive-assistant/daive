import { type QueuedMessage, sessionActivityOf, sessionStatusLookOf } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  activeSummaryOf,
  closeChoiceOf,
  composerStateOf,
  firstLine,
  groupedByWorkspace,
  listed,
  modelChoiceOf,
  modelOptionsOf,
  openSessions,
  parkedSinceOf,
  pausedUntilOf,
  placeOf,
  putBack,
  rowDetailOf,
  STATUS,
  sessionTabOf,
  sessionTabRoute,
  tabCounts,
  takeQueued,
  waitingCount,
} from "./sessionsModel.ts"
import { request, session } from "./testing.ts"

describe("activityOf", () => {
  it("tells one activity, a request waiting for me first", () => {
    assert.strictEqual(
      sessionActivityOf(session("1", "a", "running", { pending: [request("p")] })),
      "waiting",
    )
    assert.strictEqual(sessionActivityOf(session("1", "a", "running")), "working")
    assert.strictEqual(sessionActivityOf(session("1", "a", "idle")), "ready")
    assert.strictEqual(sessionActivityOf(session("1", "a", "interrupted")), "interrupted")
  })
})

describe("STATUS", () => {
  it("names every status, and tells waiting by its tone", () => {
    assert.strictEqual(STATUS.waiting.tone, "waiting")
    assert.strictEqual(STATUS.running.tone, "working")
    assert.strictEqual(new Set(Object.values(STATUS).map(({ label }) => label)).size, 9)
    // Cut short reads as a warning (amber), never as something that waits for me (orange).
    assert.strictEqual(STATUS.interrupted.tone, "warning")
    assert.strictEqual(STATUS.stopped.tone, "warning")
    // "Ready", not "Paused": an idle session reads as fine.
    assert.strictEqual(STATUS.idle.tone, "success")
  })

  it("tells a session that never had a message from one that waits for my next", () => {
    assert.strictEqual(sessionStatusLookOf(session("1", "a", "idle", { started: false })), "new")
    assert.strictEqual(sessionStatusLookOf(session("1", "a", "idle")), "idle")
    assert.strictEqual(
      sessionStatusLookOf(session("1", "a", "running", { pending: [request("p")] })),
      "waiting",
    )
  })

  it("tells a session I stopped until my next message", () => {
    assert.strictEqual(sessionStatusLookOf(session("1", "a", "idle", { stoppedAt: 5 })), "stopped")
    // Working again: the stop is behind it.
    assert.strictEqual(
      sessionStatusLookOf(session("1", "a", "running", { stoppedAt: 5 })),
      "running",
    )
  })

  it("tells a turn that waits for Claude's usage limit, until when, a request first", () => {
    const pause = { window: "session", model: null, since: 1, until: 99, refusals: 1 } as const
    const paused = session("1", "a", "running", { pause })
    assert.strictEqual(sessionStatusLookOf(paused), "paused")
    assert.strictEqual(pausedUntilOf(paused), 99)
    assert.strictEqual(STATUS.paused.tone, "neutral")
    // Not a turn that works, nor one that ended: only a running turn is paused.
    assert.isNull(pausedUntilOf(session("1", "a", "idle", { pause })))
    assert.isNull(pausedUntilOf(session("1", "a", "running", { pause: null })))
    assert.strictEqual(
      sessionStatusLookOf(session("1", "a", "running", { pause, pending: [request("p")] })),
      "waiting",
    )
  })

  it("tells a session parked once every request it waits on is set aside, since the oldest", () => {
    const parked = session("1", "a", "idle", {
      pending: [
        request("p", "Bash", {}, { parkedAt: 20 }),
        request("q", "Bash", {}, { parkedAt: 10 }),
      ],
    })
    assert.strictEqual(sessionStatusLookOf(parked), "parked")
    assert.strictEqual(parkedSinceOf(parked), 10)
    const mixed = session("1", "a", "waiting", {
      pending: [request("p", "Bash", {}, { parkedAt: 20 }), request("q")],
    })
    assert.strictEqual(sessionStatusLookOf(mixed), "waiting")
    assert.isNull(parkedSinceOf(session("1", "a", "idle")))
  })
})

describe("openSessions", () => {
  it("lists what waits for me first, then what works, then live idle sessions", () => {
    const open = openSessions([
      session("1", "b-idle", "idle", { live: true }),
      session("2", "gone", "idle"),
      session("3", "z-running", "running"),
      session("4", "a-idle", "idle", { live: true }),
      session("5", "waits", "waiting"),
      session("6", "failed", "failed"),
      session("7", "parked", "idle", { pending: [request("p", "Bash", {}, { parkedAt: 1 })] }),
    ])
    assert.deepStrictEqual(
      open.map(({ title }) => title),
      ["parked", "waits", "z-running", "a-idle", "b-idle"],
    )
  })

  it("counts the sessions that wait for me", () => {
    assert.strictEqual(waitingCount([session("1", "a", "waiting"), session("2", "b", "idle")]), 1)
  })
})

describe("the sessions list", () => {
  const all = [
    session("1", "billing fix", "idle", { workspace: "api", updatedAt: 3 }),
    session("5", "live", "idle", { workspace: "api", updatedAt: 4, live: true }),
    session("2", "docs", "running", { workspace: "web", updatedAt: 1 }),
    session("3", "release", "waiting", { workspace: "api", updatedAt: 2 }),
    session("4", "old", "failed", { workspace: "api", updatedAt: 9 }),
  ]

  it("filters by tab, workspace and words, waiting for me first, then the latest", () => {
    assert.deepStrictEqual(
      listed(all, { tab: "all", search: "", workspace: null }).map(({ id }) => id),
      ["3", "2", "4", "5", "1"],
    )
    assert.deepStrictEqual(
      listed(all, { tab: "done", search: "", workspace: "api" }).map(({ id }) => id),
      ["4", "5", "1"],
    )
    assert.deepStrictEqual(
      listed(all, { tab: "all", search: "BILL fix", workspace: null }).map(({ id }) => id),
      ["1"],
    )
    // A session is found by the name of its workspace too.
    assert.deepStrictEqual(
      listed(all, {
        tab: "all",
        search: "frontend",
        workspace: null,
        names: new Map([["web", "Frontend"]]),
      }).map(({ id }) => id),
      ["2"],
    )
  })

  it("counts each filter, whatever the search: done is all that neither waits nor works", () => {
    assert.deepStrictEqual(tabCounts(all, null), { all: 5, waiting: 1, working: 1, done: 3 })
    assert.strictEqual(tabCounts(all, "web").all, 1)
  })

  it("never counts a session that never had a message as done", () => {
    const fresh = [...all, session("6", "idea", "idle", { workspace: "api", started: false })]
    assert.deepStrictEqual(tabCounts(fresh, null), { all: 6, waiting: 1, working: 1, done: 3 })
    assert.notInclude(
      listed(fresh, { tab: "done", search: "", workspace: null }).map(({ id }) => id),
      "6",
    )
  })
})

describe("groupedByWorkspace", () => {
  it("groups by workspace, the most recent group first, those outside last", () => {
    const groups = groupedByWorkspace([
      session("1", "a", "idle", { workspace: "api", updatedAt: 3 }),
      session("2", "b", "idle", { updatedAt: 99 }),
      session("3", "c", "idle", { workspace: "web", updatedAt: 7 }),
      session("4", "d", "idle", { workspace: "api", updatedAt: 1 }),
    ])
    assert.deepStrictEqual(
      groups.map((group) => [group.workspace, group.sessions.map(({ id }) => id)]),
      [
        ["web", ["3"]],
        ["api", ["1", "4"]],
        [null, ["2"]],
      ],
    )
    assert.deepStrictEqual(groupedByWorkspace([]), [])
  })
})

describe("rowDetailOf", () => {
  it("says what a session awaits in the words of its card, never a tool's id", () => {
    assert.deepStrictEqual(
      rowDetailOf(
        session("1", "a", "waiting", {
          pending: [request("p", "Bash", { command: "git status --short\nmore" })],
        }),
      ),
      {
        kind: "waiting",
        awaited: { kind: "permission", tool: "Bash", subject: "git status --short" },
      },
    )
    const question = request("q", "AskUserQuestion", {
      questions: [
        {
          header: "Base",
          question: "Sur quelle branche ?",
          options: [{ label: "main" }],
        },
      ],
    })
    assert.deepStrictEqual(rowDetailOf(session("1", "a", "waiting", { pending: [question] })), {
      kind: "waiting",
      awaited: { kind: "question", subject: "Base\u00a0: Sur quelle branche ?" },
    })
    const plan = request("r", "ExitPlanMode", { plan: "## Plan" })
    assert.deepStrictEqual(rowDetailOf(session("1", "a", "waiting", { pending: [plan] })), {
      kind: "waiting",
      awaited: { kind: "plan" },
    })
    assert.deepStrictEqual(
      rowDetailOf(
        session("1", "a", "idle", { pending: [request("p", "Edit", {}, { parkedAt: 5 })] }),
      ),
      { kind: "parked", awaited: { kind: "permission", tool: "Edit", subject: "" }, since: 5 },
    )
  })

  it("says a turn waits for Claude's usage limit, until when, not that it works", () => {
    const pause = { window: "session", model: null, since: 1, until: 99, refusals: 1 } as const
    assert.deepStrictEqual(rowDetailOf(session("1", "a", "running", { pause })), {
      kind: "paused",
      until: 99,
    })
  })

  it("says it works, failed, was cut or stopped, and nothing at rest", () => {
    assert.deepStrictEqual(rowDetailOf(session("1", "a", "running")), { kind: "working" })
    assert.deepStrictEqual(rowDetailOf(session("1", "a", "failed")), { kind: "failed" })
    assert.deepStrictEqual(rowDetailOf(session("1", "a", "interrupted")), {
      kind: "interrupted",
    })
    assert.deepStrictEqual(rowDetailOf(session("1", "a", "idle", { stoppedAt: 7 })), {
      kind: "stopped",
      at: 7,
    })
    assert.isNull(rowDetailOf(session("1", "a", "idle")))
  })
})

describe("activeSummaryOf", () => {
  it("counts the open sessions, those that work and those that wait for me", () => {
    assert.deepStrictEqual(
      activeSummaryOf([
        session("1", "a", "running"),
        session("2", "b", "running", { pending: [request("p")] }),
        session("3", "c", "waiting"),
        session("4", "d", "idle", { live: true }),
      ]),
      { total: 4, working: 1, waiting: 2, waitingFor: "mixed" },
    )
  })

  it("does not count as working a turn that waits for Claude's usage limit", () => {
    const pause = { window: "session", model: null, since: 1, until: 99, refusals: 1 } as const
    assert.strictEqual(
      activeSummaryOf([session("1", "a", "running", { pause }), session("2", "b", "running")])
        .working,
      1,
    )
  })

  it("says what they wait for: my approval of a tool, or my answer", () => {
    const approval = session("1", "a", "running", { pending: [request("p")] })
    const question = session("2", "b", "running", {
      pending: [request("q", "AskUserQuestion", { questions: [] })],
    })
    assert.strictEqual(activeSummaryOf([approval]).waitingFor, "approval")
    assert.strictEqual(activeSummaryOf([question]).waitingFor, "answer")
    assert.strictEqual(activeSummaryOf([approval, question]).waitingFor, "mixed")
  })
})

describe("options", () => {
  it("shows a model by its alias, else Claude Code's default", () => {
    assert.strictEqual(modelChoiceOf("claude-opus-4-1"), "opus")
    assert.strictEqual(modelChoiceOf(null), "default")
    assert.strictEqual(modelChoiceOf("some-model"), "default")
  })

  it("drops the effort for a model that cannot take one", () => {
    assert.deepStrictEqual(modelOptionsOf("haiku"), { model: "haiku", effort: null })
    assert.deepStrictEqual(modelOptionsOf("default"), { model: null })
  })
})

describe("closeChoiceOf", () => {
  it("refuses while a turn is under way, not for a request parked aside", () => {
    assert.strictEqual(closeChoiceOf(session("1", "a", "running")).refused, "closeWhileWorking")
    assert.strictEqual(
      closeChoiceOf(session("1", "a", "waiting", { pending: [request("p")] })).refused,
      "closeWhileWorking",
    )
    assert.isNull(
      closeChoiceOf(
        session("1", "a", "waiting", { pending: [request("p", "Bash", {}, { parkedAt: 1 })] }),
      ).refused,
    )
    assert.isFalse(closeChoiceOf(session("1", "a", "idle")).asksWorktree)
  })
})

describe("the composer", () => {
  it("starts, replies, or queues behind a turn under way", () => {
    assert.strictEqual(
      composerStateOf({ session: session("1", "a", "idle", { started: false }), connected: true })
        .placeholder,
      "placeholderFirst",
    )
    const working = composerStateOf({ session: session("1", "a", "running"), connected: true })
    assert.deepStrictEqual(
      { send: working.send, stoppable: working.stoppable, placeholder: working.placeholder },
      { send: "queue", stoppable: true, placeholder: "placeholderQueue" },
    )
    assert.strictEqual(
      composerStateOf({ session: session("1", "a", "idle"), connected: false }).reason,
      "disconnected",
    )
    assert.isFalse(composerStateOf({ session: null, connected: true }).enabled)
  })

  it("puts the queued messages back before what I was typing", () => {
    const queued: ReadonlyArray<QueuedMessage> = [
      { id: "q1", text: "first", at: 0 },
      { id: "q2", text: "second", at: 1 },
    ]
    assert.strictEqual(putBack(queued, "typing"), "first\n\nsecond\n\ntyping")
    assert.strictEqual(putBack(queued, " "), "first\n\nsecond")
  })

  it("reads a session's tab from its route, and gives the route of each", () => {
    assert.strictEqual(sessionTabOf("/sessions/s1"), "conversation")
    assert.strictEqual(sessionTabOf("/sessions/s1/changes"), "changes")
    assert.strictEqual(sessionTabRoute("s1", "changes"), "/sessions/s1/changes")
    assert.strictEqual(sessionTabRoute("s1", "conversation"), "/sessions/s1")
  })

  it("puts back only the queued messages taken out of the queue", async () => {
    const queued: ReadonlyArray<QueuedMessage> = [
      { id: "q1", text: "first", at: 0 },
      { id: "q2", text: "sent meanwhile", at: 1 },
      { id: "q3", text: "third", at: 2 },
    ]
    const asked: Array<string> = []
    const taken = await takeQueued(queued, async (id) => {
      asked.push(id)
      return id === "q2" ? "gone" : null
    })
    assert.deepStrictEqual(asked, ["q1", "q2", "q3"])
    assert.deepStrictEqual(
      taken.map((message) => message.id),
      ["q1", "q3"],
    )
    assert.strictEqual(putBack(taken, "typing"), "first\n\nthird\n\ntyping")
  })

  it("shows a chip by its first line", () => {
    assert.strictEqual(firstLine("\n  first \nsecond"), "first")
    assert.strictEqual(firstLine(""), "")
  })
})

describe("placeOf", () => {
  const worktree = (branch: string) =>
    ({ path: "/w", branch, owned: true }) as unknown as NonNullable<
      Parameters<typeof placeOf>[0]["worktree"]
    >
  const of = (title: string, branch: string | null, workspace: string | null = "api") =>
    placeOf({
      title,
      worktree: branch === null ? null : worktree(branch),
      workspace,
      origin: null,
    })

  it("says the worktree's branch when it says more than the session's name", () => {
    assert.deepStrictEqual(of("Fix the login", "fix/login-redirect"), {
      text: "fix/login-redirect",
      mono: true,
    })
  })

  it("drops a branch named after the session, for its workspace or nothing", () => {
    assert.deepStrictEqual(of("rename-get-user", "rename-get-user"), { text: "api", mono: false })
    assert.deepStrictEqual(of("Rename get user", "daive/rename-get-user"), {
      text: "api",
      mono: false,
    })
    assert.strictEqual(of("rename-get-user", "rename-get-user", null), null)
  })

  it("says the workspace of a session without a worktree", () => {
    assert.deepStrictEqual(of("release", null), { text: "api", mono: false })
  })

  it("says its label", () => {
    const withLabel = (label: string) =>
      placeOf({
        title: "Author",
        worktree: null,
        workspace: null,
        origin: { plugin: "agent", kind: "author", label } as unknown as NonNullable<
          Parameters<typeof placeOf>[0]["origin"]
        >,
      })
    assert.deepStrictEqual(withLabel("review"), { text: "review", mono: false })
  })
})
