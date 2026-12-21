import { literal, type RunSummary } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { emptyDocument } from "../../shared/document.ts"
import type { AgentEntry } from "../../shared/rpcs.ts"
import {
  FILTER_CODEC,
  filterAgents,
  filterOfQuery,
  isFiltered,
  issueCount,
  kindChips,
  kindCounts,
  kindsOfEntry,
  NO_FILTER,
  queryOfFilter,
  runsByAgent,
  runsHref,
  statsOf,
  titleOf,
} from "./list.ts"

const entry = (
  name: string,
  label: string,
  kinds: ReadonlyArray<string>,
  more: Partial<AgentEntry> = {},
): AgentEntry => ({
  name,
  document: {
    ...emptyDocument(),
    name,
    label,
    instructions: `Work on ${name}.`,
    inputs: [{ name: "branch", type: "branch", label: literal("Branch") }],
    bindings: kinds.map((kind) => ({ kind })),
  },
  issues: [],
  digest: name,
  file: `/agents/${name}.json`,
  updatedAt: 0,
  ...more,
})

const all = [
  entry("fix-ci", "Fix the CI", ["gitlab.merge_request"]),
  entry("implement", "Résumé the issue", []),
  entry("broken", "Broken", [], { issues: [{ code: "agents.issue.labelEmpty", at: "label" }] }),
]

const summary: RunSummary = {
  id: "",
  subject: { kind: "agent", name: "" },
  digest: "",
  label: literal(""),
  targets: {},
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/w/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  sessions: [],
  status: "succeeded",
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
  createdAt: 0,
  startedAt: null,
  endedAt: null,
  updatedAt: 0,
}

describe("the list of agents", () => {
  it("searches the key, the title, the instructions and the inputs, accents aside", () => {
    const names = (query: string) =>
      filterAgents(all, { ...NO_FILTER, query }).map((one) => one.name)
    assert.deepStrictEqual(names("resume"), ["implement"])
    assert.deepStrictEqual(names("fix"), ["fix-ci"])
    assert.deepStrictEqual(names("work branch"), ["broken", "fix-ci", "implement"])
    assert.deepStrictEqual(names("nothing like it"), [])
  })

  it("filters by kind, Workspace standing for none, and by problems", () => {
    assert.deepStrictEqual(kindChips(all), ["gitlab.merge_request", null])
    const onWorkspace = filterAgents(all, { ...NO_FILTER, kinds: [null] }).map((one) => one.name)
    assert.deepStrictEqual(onWorkspace, ["broken", "implement"])
    assert.strictEqual(issueCount(all), 1)
    assert.deepStrictEqual(
      filterAgents(all, { ...NO_FILTER, withIssues: true }).map((one) => one.name),
      ["broken"],
    )
  })

  it("names an agent by its title, or by its key when it has none or does not read", () => {
    assert.strictEqual(titleOf(all[0] as AgentEntry), "Fix the CI")
    assert.strictEqual(titleOf(entry("bare", "  ", [])), "bare")
    assert.strictEqual(titleOf({ ...entry("gone", "Gone", []), document: null }), "gone")
  })

  it("counts the agents of each kind, for the filters", () => {
    assert.deepStrictEqual(
      [...kindCounts(all).entries()],
      [
        ["gitlab.merge_request", 1],
        [null, 2],
      ],
    )
  })

  it("gives an unreadable file no kind, and counts the workspace kind as Workspace once", () => {
    const unreadable = entry("unreadable", "", [], {
      document: null,
      issues: [{ code: "agents.issue.unreadable", params: { reason: "Expected a name" } }],
    })
    const onWorkspace = entry("here", "Here", ["workspace"])
    const listed = [unreadable, onWorkspace, ...all]
    assert.deepStrictEqual(kindsOfEntry(unreadable), [])
    assert.deepStrictEqual(kindsOfEntry(onWorkspace), [null])
    assert.deepStrictEqual(
      [...kindCounts(listed).entries()],
      [
        ["gitlab.merge_request", 1],
        [null, 3],
      ],
    )
    assert.deepStrictEqual(
      [...kindCounts(listed.toReversed()).keys()],
      [...kindCounts(listed).keys()],
    )
  })

  it("keeps its filter in the address", () => {
    const filter = { query: "ci", kinds: [null, "gitlab.merge_request"], withIssues: true }
    const query = queryOfFilter(filter)
    assert.strictEqual(query, "q=ci&kind=workspace&kind=gitlab.merge_request&issues=1")
    assert.deepStrictEqual(filterOfQuery(new URLSearchParams(query)), filter)
    assert.strictEqual(queryOfFilter(NO_FILTER), "")
    assert.strictEqual(FILTER_CODEC.encode(NO_FILTER), "")
    assert.strictEqual(FILTER_CODEC.encode({ ...NO_FILTER, query: "ci" }), "?q=ci")
    assert.isTrue(isFiltered(filter))
    assert.isFalse(isFiltered({ ...NO_FILTER, query: "  " }))
  })
})

describe("the runs of the agents", () => {
  it("groups the runs of each agent, latest first, and leaves other kinds out", () => {
    const run = (id: string, kind: string, name: string, createdAt: number): RunSummary => ({
      ...summary,
      id,
      subject: { kind, name },
      createdAt,
    })
    const map = runsByAgent([
      run("a", "agent", "fix-ci", 1),
      run("b", "agent", "fix-ci", 3),
      run("c", "agent", "other", 2),
      run("d", "session", "fix-ci", 4),
    ])
    assert.deepStrictEqual(
      map.get("fix-ci")?.map((one) => one.id),
      ["b", "a"],
    )
    assert.deepStrictEqual(
      map.get("other")?.map((one) => one.id),
      ["c"],
    )
    assert.strictEqual(map.size, 2)
  })

  it("leads to the runs list filtered on the agent", () => {
    assert.strictEqual(runsHref("fix-ci"), "/runs?action=agent:fix-ci")
  })

  it("tells what the runs of an agent say", () => {
    const usage = (durationMs: number, costUsd: number) => ({ durationMs, costUsd, turns: 3 })
    const stats = statsOf([
      {
        ...summary,
        id: "a",
        result: { verdict: "ok", summary: "", url: null },
        usage: usage(1_000, 0.1),
      },
      { ...summary, id: "b", status: "failed", usage: usage(3_000, 0.3) },
      { ...summary, id: "c", status: "running" },
    ])
    assert.strictEqual(stats.count, 3)
    assert.strictEqual(stats.ended, 2)
    assert.strictEqual(stats.okRate, 0.5)
    assert.strictEqual(stats.medianDurationMs, 2_000)
    assert.closeTo(stats.meanCostUsd ?? 0, 0.2, 1e-9)
    assert.deepStrictEqual(statsOf([]), {
      count: 0,
      ended: 0,
      okRate: null,
      medianDurationMs: null,
      meanCostUsd: null,
    })
  })
})
