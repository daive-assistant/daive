import {
  AttentionMessages,
  type Collision,
  literal,
  ME_GRANT,
  Notification,
  PermissionRequest,
  type ReceiptSummary,
  type Run,
  type RunStatus,
  Session,
  type Wait,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  type AttentionInputsValue,
  doneOf,
  type Fact,
  factsOf,
  rank,
} from "../../../src/server/attention/index.ts"

const request = (id: string, more: Partial<PermissionRequest> = {}) =>
  new PermissionRequest({
    id,
    tool: "Bash",
    input: { command: "pnpm test" },
    title: null,
    reason: null,
    preview: null,
    ...more,
  })

const session = (id: string, more: Partial<Session> = {}) =>
  new Session({
    id,
    title: `Session ${id}`,
    cwd: "/work/api",
    status: "idle",
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run: null,
    workspace: "api",
    worktree: null,
    result: null,
    readOutside: false,
    grant: ME_GRANT,
    createdAt: 0,
    updatedAt: 10,
    started: true,
    live: false,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
    ...more,
  })

const run = (id: string, status: RunStatus, more: Partial<Run> = {}): Run => ({
  id,
  subject: { kind: "agent", name: "fix-ci" },
  digest: "digest",
  label: literal("fix-ci"),
  targets: { mr: [{ kind: "gitlab.merge_request", id: "1:42", label: "team/api!42" }] },
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/work/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  base: null,
  changed: null,
  sessions: [],
  status,
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: null,
  produced: [],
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
  startedAt: 2,
  endedAt: null,
  updatedAt: 20,
  request: {
    subject: { kind: "agent", name: "fix-ci" },
    targets: {},
    inputs: {},
    workspace: "api",
    seen: "",
  },
  grant: ME_GRANT,
  inputs: [],
  outputs: {},
  fromParent: null,
  page: null,
  checks: null,
  outputForm: null,
  declared: null,
  ...more,
})

const notice = (id: string, kind: string, key: string, at = 30) =>
  new Notification({
    id,
    at,
    source: "core",
    kind,
    title: literal("A notice"),
    body: null,
    level: "info",
    href: null,
    key,
    readAt: null,
  })

const inputs = (more: Partial<AttentionInputsValue>): AttentionInputsValue => ({
  sessions: [],
  runs: [],
  notices: [],
  reviews: [],
  collisions: [],
  ...more,
})

/** A collision of two sessions, `fix` and `sso`, on `src/auth/session.ts` and one more file. */
const collision = (more: Partial<Collision> = {}): Collision => ({
  id: "api:0123456789ab",
  workspace: "api",
  a: { folder: "/work/fix", branch: "fix", sessions: ["fix"] },
  b: { folder: "/work/sso", branch: "sso", sessions: ["sso"] },
  base: "3f2c1a7",
  files: [
    { path: "src/auth/session.ts", kind: "content", blocks: [], moreBlocks: 0 },
    { path: "src/auth/token.ts", kind: "content", blocks: [], moreBlocks: 0 },
  ],
  moreFiles: 0,
  since: 50,
  checkedAt: 60,
  seen: "seen",
  told: null,
  ...more,
})

const ids = (facts: ReadonlyArray<Fact>) => facts.map((fact) => fact.id)

describe("factsOf: a collision of two worktrees", () => {
  const sessions = [
    session("fix", { title: "Fix token refresh" }),
    session("sso", { title: "Add SSO login" }),
  ]

  it("is one line of the review group, by its sessions, its first file and its since", () => {
    const [fact, ...others] = factsOf(inputs({ sessions, collisions: [collision()] }))
    assert.deepStrictEqual(others, [])
    assert.strictEqual(fact?.id, "collision:api:0123456789ab@50")
    assert.strictEqual(fact?.group, "review")
    assert.deepStrictEqual(fact?.source, { _tag: "Collision", id: "api:0123456789ab" })
    assert.strictEqual(fact?.since, 50)
    assert.strictEqual(fact?.done, "hide")
    assert.deepStrictEqual(fact?.title, AttentionMessages.text("title.collision"))
    assert.deepStrictEqual(
      fact?.context,
      AttentionMessages.text("context.collision", {
        a: "Fix token refresh",
        b: "Add SSO login",
        path: "src/auth/session.ts",
        more: 1,
      }),
    )
    assert.deepStrictEqual(fact?.why, AttentionMessages.text("why.collision"))
  })

  it("leaves the desk once I told both, while a side still works", () => {
    const told = collision({ told: { at: 70, keeps: "a" } })
    for (const working of [
      session("sso", { status: "running" }),
      session("sso", { pending: [request("q")] }),
    ]) {
      assert.deepStrictEqual(
        ids(factsOf(inputs({ sessions: [session("fix"), working], collisions: [told] }))),
        ["request:sso:q"].filter(() => working.pending.length > 0),
      )
    }
  })

  it("comes back with its own words when both sides rest and it is still there", () => {
    const told = collision({ told: { at: 70, keeps: "a" } })
    // An open process alone is not work: the turn is over.
    const rest = [session("fix", { live: true }), session("sso", { live: true })]
    const [fact] = factsOf(inputs({ sessions: rest, collisions: [told] }))
    assert.strictEqual(fact?.id, "collision:api:0123456789ab@50")
    assert.deepStrictEqual(fact?.why, AttentionMessages.text("why.collisionTold"))
  })

  it("goes when I hid it, and comes back as another line when it starts again", () => {
    const hidden = new Set(["collision:api:0123456789ab@50"])
    assert.deepStrictEqual(
      ids(factsOf(inputs({ sessions, collisions: [collision()] }), hidden)),
      [],
    )
    assert.deepStrictEqual(
      ids(factsOf(inputs({ sessions, collisions: [collision({ since: 90 })] }), hidden)),
      ["collision:api:0123456789ab@90"],
    )
  })

  it("is hidden by its done, and ranks with what is done and unread", () => {
    const value = inputs({ sessions, collisions: [collision()] })
    const facts = factsOf(value)
    assert.deepStrictEqual(doneOf(value, facts, ["collision:api:0123456789ab@50"]), {
      dismiss: [],
      read: [],
      hide: ["collision:api:0123456789ab@50"],
    })
    assert.deepStrictEqual(
      rank(facts, new Map(), 100).items.map((item) => item.tier),
      ["review"],
    )
  })
})

describe("factsOf", () => {
  it("tells a review Claude answered while notes of it are open, in place of the answer", () => {
    const review = {
      session: "s",
      id: "rv_k3x9m2q7wd",
      round: 1,
      answeredAt: 40,
      open: 3,
      changed: 2,
    }
    const told = notice("n", "session.finished", "session:s")
    const facts = factsOf(inputs({ sessions: [session("s")], notices: [told], reviews: [review] }))
    assert.deepStrictEqual(ids(facts), ["review:s:rv_k3x9m2q7wd@40"])
    const [line] = facts
    assert.deepStrictEqual(line?.source, { _tag: "Review", session: "s", round: 1 })
    assert.strictEqual(line?.group, "review")
    assert.strictEqual(line?.done, "hide")
    assert.strictEqual(line?.href, "/sessions/s/changes")
    assert.strictEqual(line?.since, 40)
    assert.deepStrictEqual(
      line?.why,
      AttentionMessages.text("why.reviewAnswered", { changed: 2, open: 3 }),
    )
    // Hidden, it is gone, and the answer does not come back in its place.
    assert.deepStrictEqual(
      ids(
        factsOf(
          inputs({ sessions: [session("s")], notices: [told], reviews: [review] }),
          new Set(["review:s:rv_k3x9m2q7wd@40"]),
        ),
      ),
      [],
    )
    // Every note settled, a session that works again, or one no longer held: nothing.
    for (const sessions of [[session("s", { status: "running" })], []]) {
      assert.deepStrictEqual(ids(factsOf(inputs({ sessions, reviews: [review] }))), [])
    }
    assert.deepStrictEqual(
      ids(factsOf(inputs({ sessions: [session("s")], reviews: [{ ...review, open: 0 }] }))),
      [],
    )
    // A request of the session is its line.
    assert.deepStrictEqual(
      ids(
        factsOf(
          inputs({ sessions: [session("s", { pending: [request("q")] })], reviews: [review] }),
        ),
      ),
      ["request:s:q"],
    )
  })

  it("gives a live request its deadline, a parked one the time it parked at", () => {
    const facts = factsOf(
      inputs({
        sessions: [
          session("a", {
            status: "waiting",
            pending: [request("r1", { askedAt: 100, parksAt: 700 })],
          }),
          session("b", { pending: [request("r2", { parkedAt: 900 })] }),
        ],
      }),
    )
    assert.deepStrictEqual(
      facts.map(({ id, group, since, expiresAt, href }) => ({ id, group, since, expiresAt, href })),
      [
        {
          id: "request:a:r1",
          group: "answer",
          since: 100,
          expiresAt: 700,
          href: "/sessions/a?request=r1",
        },
        {
          id: "request:b:r2",
          group: "answer",
          since: 900,
          expiresAt: null,
          href: "/sessions/b?request=r2",
        },
      ],
    )
    const { items } = rank(facts, new Map(), 0)
    assert.deepStrictEqual(
      items.map((item) => item.tier),
      ["expiring", "blocking"],
    )
    assert.deepStrictEqual(facts[0]?.why, {
      key: "core.attention.why.permission",
      params: { tool: "Bash" },
    })
  })

  it("gives a run that waits on its session's request one line: the request's, for the run", () => {
    const facts = factsOf(
      inputs({
        sessions: [
          session("s", { run: "r", status: "waiting", pending: [request("q", { parksAt: 5 })] }),
        ],
        runs: [
          run("r", "waiting", {
            sessions: ["s"],
            waitingForMe: true,
            waits: [{ _tag: "Session", id: "w", since: 1, session: "s", request: "q" }],
          }),
        ],
      }),
    )
    assert.deepStrictEqual(ids(facts), ["request:s:q"])
    assert.strictEqual(
      (facts[0]?.context as { readonly key: string } | null)?.key,
      "core.attention.context.forRun",
    )
  })

  it("follows a chain of children to the one that waits, under the root's title", () => {
    const confirm: Wait = {
      _tag: "Confirm",
      id: "c",
      since: 7,
      preview: {
        operation: "gitlab.post_review",
        label: literal("Post a review"),
        target: null,
        text: null,
        facts: [],
      },
      allow: null,
      deny: null,
    }
    const facts = factsOf(
      inputs({
        runs: [
          run("root", "waiting", {
            waitingForMe: true,
            waits: [{ _tag: "Child", id: "w1", since: 3, run: "mid", reason: literal("…") }],
          }),
          run("mid", "waiting", {
            parent: "root",
            label: literal("mid"),
            waits: [{ _tag: "Child", id: "w2", since: 4, run: "leaf", reason: literal("…") }],
          }),
          run("leaf", "waiting", { parent: "mid", label: literal("leaf"), waits: [confirm] }),
        ],
      }),
    )
    assert.deepStrictEqual(ids(facts), ["run:leaf:c"])
    assert.deepStrictEqual(facts[0]?.source, { _tag: "Run", id: "leaf", wait: "c" })
    assert.strictEqual(facts[0]?.since, 7)
    assert.strictEqual(facts[0]?.href, "/runs/leaf")
    assert.deepStrictEqual(facts[0]?.title, {
      key: "core.attention.title.run",
      params: { action: { literal: "fix-ci" }, targets: "team/api!42" },
    })
    assert.deepStrictEqual(facts[0]?.why, { key: "core.attention.why.runConfirm" })
  })

  it("gives each question of a run one line to answer, gone once I answered it", () => {
    const ask = (id: string, answered: boolean): Wait => ({
      _tag: "Ask",
      id: `ask:${id}`,
      since: 9,
      form: { title: literal(`Question ${id}`), show: null, fields: [], choices: [] },
      answer: answered ? { choice: "go", values: {} } : null,
    })
    const facts = factsOf(
      inputs({
        runs: [
          run("r", "waiting", {
            waitingForMe: true,
            waits: [ask("budget", false), ask("cut", false), ask("sent", true)],
          }),
        ],
      }),
    )
    assert.deepStrictEqual(ids(facts), ["run:r:ask:budget", "run:r:ask:cut"])
    assert.strictEqual(facts[0]?.group, "answer")
    assert.deepStrictEqual(facts[0]?.source, { _tag: "Run", id: "r", wait: "ask:budget" })
    assert.deepStrictEqual(facts[0]?.why, { key: "core.attention.why.runAsk" })
    assert.deepStrictEqual(facts[0]?.context, literal("Question budget"))
    assert.strictEqual(facts[0]?.since, 9)
  })

  it("gives a run that waits on nothing listed one line, which opens its page", () => {
    const facts = factsOf(inputs({ runs: [run("r", "waiting", { waitingForMe: true })] }))
    assert.deepStrictEqual(ids(facts), ["run:r:waiting"])
    assert.strictEqual(facts[0]?.href, "/runs/r")
    assert.isNull(facts[0]?.done)
  })

  it("gives a finished agent one line, its run's, though both it and its session told", () => {
    const facts = factsOf(
      inputs({
        sessions: [session("s", { run: "r" })],
        runs: [run("r", "succeeded", { sessions: ["s"], endedAt: 25 })],
        notices: [
          notice("n1", "run.succeeded", "run:r"),
          notice("n2", "session.finished", "session:s"),
        ],
      }),
    )
    assert.deepStrictEqual(ids(facts), ["notice:n1"])
    assert.strictEqual(facts[0]?.group, "review")
    assert.strictEqual(facts[0]?.done, "read")
  })

  it("flags a result whose receipt says stale or failed, and says why", () => {
    const seen = (signal: ReceiptSummary["signal"]): ReceiptSummary => ({
      signal,
      files: 2,
      ran: 1,
      failed: 0,
      editedAfter: [],
      editedAfterCount: 0,
      check: null,
    })
    const line = (signal: ReceiptSummary["signal"] | null) =>
      factsOf(
        inputs({
          sessions: [session("s", { receipt: signal === null ? null : seen(signal) })],
          notices: [notice("n", "session.finished", "session:s")],
        }),
      )[0]
    const stale = line("stale")
    assert.isTrue(stale?.flagged)
    assert.deepStrictEqual(stale?.why, AttentionMessages.text("why.sessionFinishedStale"))
    const failed = line("failed")
    assert.isTrue(failed?.flagged)
    assert.deepStrictEqual(failed?.why, AttentionMessages.text("why.sessionFinishedFailed"))
    for (const signal of ["fresh", "unchecked", "unclear", "quiet", null] as const) {
      assert.isFalse(line(signal)?.flagged)
      assert.deepStrictEqual(line(signal)?.why, AttentionMessages.text("why.sessionFinished"))
    }
    const finished = factsOf(
      inputs({
        sessions: [session("t", { run: "r" })],
        runs: [run("r", "succeeded", { sessions: ["t"], endedAt: 25, receipt: seen("stale") })],
        notices: [notice("n", "run.succeeded", "run:r")],
      }),
    )
    assert.isTrue(finished[0]?.flagged)
    assert.deepStrictEqual(finished[0]?.why, AttentionMessages.text("why.runSucceededStale"))
  })

  it("puts a flagged answer before an older one in the same place", () => {
    const flaggedSeen: ReceiptSummary = {
      signal: "failed",
      files: 1,
      ran: 1,
      failed: 1,
      editedAfter: [],
      editedAfterCount: 0,
      check: null,
    }
    const view = rank(
      factsOf(
        inputs({
          sessions: [session("old"), session("new", { receipt: flaggedSeen })],
          notices: [
            notice("n1", "session.finished", "session:old", 10),
            notice("n2", "session.finished", "session:new", 20),
          ],
        }),
      ),
      new Map(),
      100,
    )
    assert.deepStrictEqual(
      view.items.map((item) => item.id),
      ["notice:n2", "notice:n1"],
    )
  })

  it("gives a broken run a line until I dismiss it", () => {
    const failed = run("r", "failed", { waitingForMe: true, endedAt: 50 })
    const facts = factsOf(inputs({ runs: [failed] }))
    assert.deepStrictEqual(ids(facts), ["run:r:failed@50"])
    assert.strictEqual(facts[0]?.done, "dismiss")
    assert.deepStrictEqual(ids(factsOf(inputs({ runs: [{ ...failed, waitingForMe: false }] }))), [])
  })

  it("gives nothing for an unread answer once Claude works again", () => {
    const told = notice("n", "session.finished", "session:s")
    assert.deepStrictEqual(ids(factsOf(inputs({ sessions: [session("s")], notices: [told] }))), [
      "notice:n",
    ])
    assert.deepStrictEqual(
      ids(factsOf(inputs({ sessions: [session("s", { status: "running" })], notices: [told] }))),
      [],
    )
  })

  it("gives a session's failure and its cut by a restart a line, the cut until I hide it", () => {
    const facts = factsOf(
      inputs({
        sessions: [session("f", { status: "failed" }), session("c", { status: "interrupted" })],
        notices: [notice("n", "session.failed", "session:f")],
      }),
    )
    assert.deepStrictEqual(ids(facts), ["notice:n", "session-cut:c@10"])
    assert.deepStrictEqual(
      facts.map((fact) => fact.done),
      ["read", "hide"],
    )
    const hidden = factsOf(
      inputs({ sessions: [session("c", { status: "interrupted" })] }),
      new Set(["session-cut:c@10"]),
    )
    assert.deepStrictEqual(ids(hidden), [])
  })

  it("gives a run held for my go-ahead a line of the place to approve, with its own note", () => {
    const hold = { since: 40, rank: 1, notBefore: null, approval: true, tries: 0, changes: [] }
    const facts = factsOf(
      inputs({
        runs: [
          run("a", "queued", { hold: { ...hold, note: null } }),
          run("b", "queued", { hold: { ...hold, since: 50, note: literal("The plan changed") } }),
          // Queued on its turn, not on my yes: no line. A step is its root's.
          run("c", "queued", { hold: { ...hold, approval: false, note: null } }),
          run("d", "queued", { parent: "a", hold: { ...hold, note: null } }),
        ],
      }),
    )
    assert.deepStrictEqual(
      facts.map(({ id, group, since, done, href }) => ({ id, group, since, done, href })),
      [
        { id: "run:a:approval", group: "approve", since: 40, done: null, href: "/runs/a" },
        { id: "run:b:approval", group: "approve", since: 50, done: null, href: "/runs/b" },
      ],
    )
    assert.deepStrictEqual(facts[0]?.why, AttentionMessages.text("why.held"))
    assert.deepStrictEqual(facts[1]?.why, literal("The plan changed"))
    assert.deepStrictEqual(
      rank(facts, new Map(), 100).items.map((item) => item.tier),
      ["approve", "approve"],
    )
  })

  it("gives a session of a run that works no line of its own", () => {
    const facts = factsOf(
      inputs({
        sessions: [session("s", { run: "r", status: "failed" })],
        runs: [run("r", "running", { sessions: ["s"] })],
        notices: [notice("n", "session.failed", "session:s")],
      }),
    )
    assert.deepStrictEqual(ids(facts), [])
  })

  it("reads no notice that is read, nor one of a plugin", () => {
    const read = new Notification({ ...notice("n", "session.finished", "session:s"), readAt: 40 })
    const plugin = new Notification({
      ...notice("m", "session.finished", "session:s"),
      source: "tally",
    })
    assert.deepStrictEqual(
      ids(factsOf(inputs({ sessions: [session("s")], notices: [read, plugin] }))),
      [],
    )
  })
})

describe("doneOf", () => {
  /** What "done" on `ids` does, the lines computed from `value`. */
  const doing = (value: AttentionInputsValue, ids: ReadonlyArray<string>) =>
    doneOf(value, factsOf(value), ids)

  it("reads both notices of a finished agent, its run's line standing for its session", () => {
    const value = inputs({
      sessions: [session("s", { run: "r" })],
      runs: [run("r", "succeeded", { sessions: ["s"], endedAt: 25 })],
      notices: [
        notice("n1", "run.succeeded", "run:r"),
        notice("n2", "session.finished", "session:s"),
        notice("n3", "session.finished", "session:other"),
      ],
    })
    assert.deepStrictEqual(doing(value, ["notice:n1"]), {
      dismiss: [],
      read: ["n1", "n2"],
      hide: [],
    })
  })

  it("dismisses a broken run, and reads what its run and its steps' sessions told", () => {
    const value = inputs({
      sessions: [session("s", { run: "child", status: "failed" })],
      runs: [
        run("r", "failed", { waitingForMe: true, endedAt: 50 }),
        run("child", "failed", { parent: "r", sessions: ["s"] }),
      ],
      notices: [notice("n1", "run.failed", "run:r"), notice("n2", "session.failed", "session:s")],
    })
    assert.deepStrictEqual(doing(value, ["run:r:failed@50"]), {
      dismiss: ["r"],
      read: ["n1", "n2"],
      hide: [],
    })
  })

  it("reads a session's notice, hides its cut, and skips what has no done or is gone", () => {
    const value = inputs({
      sessions: [
        session("f", { status: "failed" }),
        session("c", { status: "interrupted" }),
        session("a", { pending: [request("q", { parksAt: 100 })] }),
      ],
      notices: [notice("n", "session.failed", "session:f")],
    })
    assert.deepStrictEqual(
      doing(value, ["notice:n", "session-cut:c@10", "request:a:q", "notice:gone"]),
      { dismiss: [], read: ["n"], hide: ["session-cut:c@10"] },
    )
  })
})
