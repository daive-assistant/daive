import {
  type HoldReason,
  ME_GRANT,
  Session,
  SessionOrigin,
  type WorkNode,
} from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import {
  doneOf,
  faceOf,
  heldRunsOf,
  heldWhyOf,
  idleOf,
  restingOf,
  startable,
  tilesOf,
  withSession,
} from "./roots.ts"
import { DOZE, LINGER, seat } from "./seats.ts"
import { emptyWall } from "./wall.ts"

/** A node of the tree of work, working, started at `startedAt`; `change` what differs. */
const node = (id: string, change: Partial<WorkNode> = {}): WorkNode => ({
  id,
  parent: null,
  kind: id.startsWith("run:") ? "run" : id.startsWith("session:") ? "session" : "agent",
  title: literal(id),
  detail: null,
  state: "working",
  why: null,
  startedAt: 1_000,
  endedAt: null,
  progress: null,
  usage: null,
  href: null,
  can: [],
  ...change,
})

const NO_IDLE: ReadonlyMap<string, number> = new Map()

/** The review of `team/api!42`: a run, its session, four subagents, two of them done. */
const FANOUT: ReadonlyArray<WorkNode> = [
  node("run:review", { title: literal("Review on team/api!42"), href: "/runs/review" }),
  node("session:rs", { parent: "run:review", startedAt: 1_100 }),
  ...[1, 2, 3, 4].map((n) =>
    node(`task:rs/a${n}`, {
      parent: "session:rs",
      startedAt: 1_200 + n,
      ...(n <= 2 ? { state: "done" as const, endedAt: 1_300 + n } : {}),
    }),
  ),
]

const ids = (nodes: ReadonlyArray<{ readonly id: string }>) => nodes.map((one) => one.id)

describe("the roots of the work as tiles", () => {
  it("gives a run with four subagents one tile, its session standing for it, four marks", () => {
    const tiles = tilesOf(FANOUT, NO_IDLE)
    assert.deepStrictEqual(ids(tiles), ["run:review"])
    const [tile] = tiles
    assert.strictEqual(tile?.session, "rs")
    assert.deepStrictEqual(ids(tile?.children ?? []), [
      "task:rs/a1",
      "task:rs/a2",
      "task:rs/a3",
      "task:rs/a4",
    ])
    assert.deepStrictEqual(doneOf(tile?.children ?? []), { done: 2, total: 4 })
    assert.strictEqual(tile?.state, "working")
    assert.strictEqual(tile?.href, "/runs/review")
    // Its face: the one at work that started last.
    assert.strictEqual(tile?.face, "task:rs/a4")
  })

  const table: ReadonlyArray<{
    readonly name: string
    readonly nodes: ReadonlyArray<WorkNode>
    readonly tiles: ReadonlyArray<readonly [string, string]>
  }> = [
    {
      name: "a session alone is one tile, in its own state",
      nodes: [node("session:a", { state: "done", endedAt: 2_000 })],
      tiles: [["session:a", "done"]],
    },
    {
      name: "what needs me anywhere in a tree makes the tile need me",
      nodes: [
        node("run:r", { state: "waiting" }),
        node("session:s", { parent: "run:r", state: "done", endedAt: 2_000 }),
        node("task:s/t", { parent: "session:s", state: "needsMe" }),
      ],
      tiles: [["run:r", "needsMe"]],
    },
    {
      name: "a run whose root ended works while one of its children does",
      nodes: [
        node("run:r", { state: "done", endedAt: 2_000 }),
        node("run:child", { parent: "run:r", state: "working" }),
      ],
      tiles: [["run:r", "working"]],
    },
    {
      name: "a run held in the queue is no tile; a script that ended is one",
      nodes: [
        node("run:held", { state: "held" }),
        node("run:list-targets", { state: "done", endedAt: 2_000 }),
      ],
      tiles: [["run:list-targets", "done"]],
    },
    {
      name: "a task or a step whose parent is out of sight is never a tile",
      nodes: [node("task:gone/t", { parent: "session:gone" }), node("step:r/1")],
      tiles: [],
    },
    {
      name: "a session never started is done, said New",
      nodes: [node("session:new", { state: "held" })],
      tiles: [["session:new", "done"]],
    },
    {
      name: "roots come in the order they started",
      nodes: [node("session:b", { startedAt: 3_000 }), node("run:a", { startedAt: 2_000 })],
      tiles: [
        ["run:a", "working"],
        ["session:b", "working"],
      ],
    },
  ]
  for (const one of table) {
    it(one.name, () => {
      assert.deepStrictEqual(
        tilesOf(one.nodes, NO_IDLE).map((tile): readonly [string, string] => [tile.id, tile.state]),
        one.tiles as Array<readonly [string, string]>,
      )
    })
  }

  it("ends a tile at its root's end, and none while it lives", () => {
    const [ended] = tilesOf([node("run:r", { state: "failed", endedAt: 2_500 })], NO_IDLE)
    assert.strictEqual(ended?.endedAt, 2_500)
    const [fresh] = tilesOf([node("session:n", { state: "held", startedAt: 1_000 })], NO_IDLE)
    assert.strictEqual(fresh?.endedAt, 1_000)
    assert.strictEqual(fresh?.until, 1_000 + LINGER)
    assert.deepStrictEqual(fresh?.word, { key: "multiplex.fresh" })
  })

  it("is idle only while it waits on something else than me, since `idle` says", () => {
    const idle = new Map([["session:w", 4_000]])
    const [waiting] = tilesOf([node("session:w", { state: "waiting" })], idle)
    assert.strictEqual(waiting?.idleSince, 4_000)
    const [working] = tilesOf([node("session:w")], idle)
    assert.isNull(working?.idleSince)
  })

  it("keeps one line of a title from outside", () => {
    const [tile] = tilesOf([node("run:r", { title: literal("Two\nlines") })], NO_IDLE)
    assert.deepStrictEqual(tile?.title, { literal: "Two lines" })
  })
})

describe("the face of a tile", () => {
  const children = (states: ReadonlyArray<WorkNode["state"]>) =>
    states.map((state, n) =>
      node(`task:s/${n}`, {
        state,
        startedAt: 1_000 + n,
        endedAt: state === "done" || state === "failed" ? 5_000 - n : null,
      }),
    )
  const table: ReadonlyArray<{
    readonly name: string
    readonly states: ReadonlyArray<WorkNode["state"]>
    readonly kept: string | null
    readonly face: string | null
  }> = [
    { name: "none without children", states: [], kept: null, face: null },
    {
      name: "the oldest that needs me",
      states: ["working", "needsMe", "needsMe"],
      kept: null,
      face: "task:s/1",
    },
    {
      name: "else the one at work that started last",
      states: ["working", "done", "working"],
      kept: null,
      face: "task:s/2",
    },
    { name: "else the last that ended", states: ["done", "failed"], kept: null, face: "task:s/0" },
    {
      name: "the one kept while it is still a child, even when another needs me",
      states: ["working", "needsMe"],
      kept: "task:s/0",
      face: "task:s/0",
    },
    {
      name: "a kept one gone gives way",
      states: ["working", "needsMe"],
      kept: "task:s/9",
      face: "task:s/1",
    },
  ]
  for (const one of table) {
    it(one.name, () => {
      assert.strictEqual(faceOf({ children: children(one.states) }, one.kept), one.face)
    })
  }
})

/** A session of the workspace `api` that works; `change` what differs. */
const sessionOf = (
  id: string,
  change: Partial<ConstructorParameters<typeof Session>[0]> = {},
): Session =>
  new Session({
    id,
    title: id,
    cwd: "/work/api",
    status: "running",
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
    createdAt: 1_000,
    updatedAt: 2_000,
    started: true,
    live: true,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
    ...change,
  })

describe("a session's root, told what its session says", () => {
  const rootOf = (nodes: ReadonlyArray<WorkNode>) => {
    const [tile] = tilesOf(nodes, NO_IDLE)
    if (tile === undefined) throw new Error("no tile")
    return tile
  }

  it("waits for a place, with why, for a first message queued past the places", () => {
    const tile = rootOf([node("session:late", { state: "held" })])
    const late = sessionOf("late", {
      status: "idle",
      started: false,
      awaitsPlace: { since: 1_500, working: 6, atOnce: 6 },
    })
    const told = withSession(tile, late, new Map([["session:late", 1_600]]), 5_000)
    assert.strictEqual(told?.state, "waiting")
    assert.isNull(told?.endedAt)
    assert.strictEqual(told?.idleSince, 1_600)
    assert.isUndefined(told?.word)
    assert.deepStrictEqual(told?.why, {
      key: "core.sessions.tooManyProcesses",
      params: { max: 6 },
    })
  })

  it("has no tile for a plugin's panel", () => {
    const tile = rootOf([node("session:author")])
    const author = sessionOf("author", {
      origin: new SessionOrigin({ plugin: "agents", kind: "author", panel: true }),
    })
    assert.isNull(withSession(tile, author, NO_IDLE, 5_000))
  })

  it("works while a task of its tree works, though its turn ended", () => {
    const tile = rootOf([
      node("session:s", { state: "done", endedAt: 2_000 }),
      node("task:s/t", { parent: "session:s" }),
    ])
    const told = withSession(tile, sessionOf("s", { status: "idle" }), NO_IDLE, 5_000)
    assert.strictEqual(told?.state, "working")
    assert.isNull(told?.endedAt)
  })

  it("names where it works", () => {
    const told = withSession(rootOf([node("session:s")]), sessionOf("s"), NO_IDLE, 5_000)
    assert.deepStrictEqual(told?.detail, { literal: "api" })
  })
})

describe("what rests and what is held", () => {
  it("dates the idle from the first time this tab saw it wait, an asleep one DOZE before", () => {
    const tiles = [
      { id: "a", state: "waiting" as const },
      { id: "b", state: "waiting" as const },
      { id: "c", state: "working" as const },
    ]
    const idle = idleOf(
      new Map([
        ["a", 100],
        ["c", 50],
      ]),
      tiles,
      new Set(["b"]),
      9_000,
    )
    assert.deepStrictEqual(
      [...idle],
      [
        ["a", 100],
        ["b", 9_000 - DOZE],
      ],
    )
  })

  it("rests what waits on the world past its doze, not what I took off", () => {
    const tiles = tilesOf(
      [node("session:z", { state: "waiting" }), node("session:o", { state: "waiting" })],
      new Map([
        ["session:z", 1_000],
        ["session:o", 1_000],
      ]),
    )
    const wall = { ...emptyWall(0), off: ["session:o"] }
    assert.deepStrictEqual(ids(restingOf(wall, tiles, 1_000 + DOZE - 1)), [])
    assert.deepStrictEqual(ids(restingOf(wall, tiles, 1_000 + DOZE)), ["session:z"])
  })

  it("gives a woken session its seat back, when it is free", () => {
    const at = (now: number) => ({ now, still: false, open: new Set<string>() })
    const nodes = (z: WorkNode["state"]) => [
      node("session:a", { startedAt: 1 }),
      node("session:z", { startedAt: 2, state: z }),
      node("session:c", { startedAt: 3 }),
    ]
    const seated = seat(emptyWall(0), tilesOf(nodes("working"), NO_IDLE), at(10)).wall
    assert.deepStrictEqual(seated.seats, ["session:a", "session:z", "session:c"])
    // Asleep: it gives its seat back at once.
    const idle = idleOf(NO_IDLE, tilesOf(nodes("waiting"), NO_IDLE), new Set(["session:z"]), 20)
    const asleep = seat(seated, tilesOf(nodes("waiting"), idle), at(20)).wall
    assert.deepStrictEqual(asleep.seats, ["session:a", null, "session:c"])
    // Woken: the same seat, though a newcomer came meanwhile.
    const woken = seat(
      asleep,
      [
        ...tilesOf(nodes("working"), NO_IDLE),
        ...tilesOf([node("run:new", { startedAt: 0 })], NO_IDLE),
      ],
      at(30),
    ).wall
    assert.strictEqual(woken.seats.indexOf("session:z"), 1)
  })

  it("lists the runs held in the queue, oldest first, at any depth", () => {
    const held = heldRunsOf([
      node("run:b", { state: "held", startedAt: 2 }),
      node("run:a", { state: "held", startedAt: 1, parent: "run:x" }),
      node("session:h", { state: "held" }),
      node("run:w"),
    ])
    assert.deepStrictEqual(ids(held), ["run:a", "run:b"])
  })

  it("says why a run is held as far as the wall can, and whether Start now can start it", () => {
    const held = node("run:h", { state: "held", why: literal("noted") })
    const slot: HoldReason = { _tag: "Slot", working: 4, atOnce: 4, alone: false }
    assert.deepStrictEqual(heldWhyOf([slot], held), {
      key: "multiplex.placesTaken",
      params: { count: 4 },
    })
    assert.deepStrictEqual(heldWhyOf([], held), { literal: "noted" })
    assert.deepStrictEqual(heldWhyOf([{ _tag: "Later", at: 5_000, note: null }], held), {
      key: "multiplex.notBefore",
      params: { at: 5_000 },
    })
    assert.isTrue(startable([slot]))
    assert.isFalse(startable([{ _tag: "Approval", note: null }]))
  })
})
