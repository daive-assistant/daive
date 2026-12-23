import { assert, describe, it } from "@effect/vitest"
import type { Launchable } from "../actions/Action.ts"
import { isTextKey, type Text } from "../values/Text.ts"
import {
  adoptedPlaceOf,
  adoptedRunOf,
  type LaunchPlan,
  type Need,
  NO_CHOICES,
  type PlanRun,
  readKeyOf,
  reusedRunsOf,
} from "./Launch.ts"
import { isGitBranchName, plan } from "./plan.ts"
import {
  api,
  fixCi,
  here,
  ISSUE,
  input,
  isolated,
  issue1,
  launchable,
  MR,
  mr7,
  mr42,
  mrIn,
  planInput,
  review,
  sessionBranch,
  sessionNew,
  snapshot,
  threads,
  triage,
  workspaces,
  wsApi,
  wsNotes,
  wt,
} from "./testFixtures.ts"

const keyOf = (text: Text) => (isTextKey(text) ? text.key : "literal")

/** A need as a short string: its tag and what tells it apart. */
const show = (need: Need): string => {
  switch (need._tag) {
    case "Issues":
      return `Issues:${need.issues.map((issue) => issue.code).join(",")}`
    case "NotOffered":
      return `NotOffered:${need.kind}`
    case "Target":
      return `Target:${need.role}:${need.kind}`
    case "TargetGone":
      return `TargetGone:${need.target.id}`
    case "TooMany":
      return `TooMany:${need.role}:${need.max}`
    case "Workspace":
      return `Workspace:${need.options.join("|")}:${need.linked.join("|")}`
    case "NoWorkspace":
    case "Checkout":
      return `${need._tag}:${keyOf(need.reason)}`
    case "Input":
      return `Input:${need.name}:${need.issue?.code ?? "null"}`
    case "Reading":
      return `Reading:${need.name}`
    case "Changed":
      return "Changed"
    case "Busy":
      return `Busy:${need.run}:${need.target.id}`
  }
}
const needsOf = (planned: LaunchPlan) => planned.needs.map(show)
const inputOf = (planned: LaunchPlan, name: string) => {
  const found = planned.inputs.find((one) => one.name === name)
  if (found === undefined) throw new Error(`no input ${name}`)
  return found
}

const jobsKey = readKeyOf({ _tag: "Field", target: mr42.ref, field: "failed_jobs" })
const jobsDone = { [jobsKey]: { _tag: "Done", value: ["lint failed"] } } as const
const jobsFailed = {
  [jobsKey]: { _tag: "Failed", reason: { literal: "The forge did not answer" } },
} as const

describe("plan", () => {
  it("asks to read a lazy field it does not have", () => {
    const planned = plan(planInput(fixCi, [mr42]))
    assert.strictEqual(inputOf(planned, "failed_jobs").state, "reading")
    assert.deepStrictEqual(planned.reads, [
      { _tag: "Field", target: mr42.ref, field: "failed_jobs" },
    ])
    assert.deepStrictEqual(needsOf(planned), ["Reading:failed_jobs"])
    assert.isNull(planned.seen)
    assert.isNull(planned.request)
  })

  it("plans everything once the read is done", () => {
    const planned = plan(planInput(fixCi, [mr42], { reads: jobsDone }))
    assert.deepStrictEqual(planned.needs, [])
    assert.deepStrictEqual(planned.reads, [])
    assert.deepStrictEqual(planned.placement, {
      workspace: "api",
      checkout: { _tag: "Branch", branch: "feat/x" },
      path: "/code/api/.claude/worktrees/feat-x",
    })
    assert.strictEqual(inputOf(planned, "failed_jobs").trust, "team")
    assert.deepStrictEqual(inputOf(planned, "failed_jobs").value, ["lint failed"])
    assert.deepStrictEqual(planned.request?.inputs, {})
    assert.deepStrictEqual(planned.request?.targets, { mr: [mr42.ref] })
    assert.isNotNull(planned.seen)
    assert.strictEqual(planned.request?.seen, planned.seen)
  })

  it("fetches the branch of a target from the ref it names", () => {
    const fork = { ...mr42, branch: "pull-42", branchRef: "refs/pull/42/head" }
    assert.deepStrictEqual(
      plan(planInput(fixCi, [fork], { reads: jobsDone })).placement?.checkout,
      {
        _tag: "Branch",
        branch: "pull-42",
        ref: "refs/pull/42/head",
      },
    )
  })

  it("leaves a required input whose read failed to type, with why", () => {
    const planned = plan(planInput(fixCi, [mr42], { reads: jobsFailed }))
    const jobs = inputOf(planned, "failed_jobs")
    assert.strictEqual(jobs.state, "missing")
    assert.deepStrictEqual(jobs.note, { literal: "The forge did not answer" })
    assert.deepStrictEqual(needsOf(planned), ["Input:failed_jobs:null"])
  })

  it("takes what the person typed after a failed read", () => {
    const planned = plan(
      planInput(fixCi, [mr42], {
        reads: jobsFailed,
        choices: { ...NO_CHOICES, inputs: { failed_jobs: ["unit tests"] } },
      }),
    )
    const jobs = inputOf(planned, "failed_jobs")
    assert.deepStrictEqual([jobs.state, jobs.source, jobs.trust], ["ready", "typed", "own"])
    assert.deepStrictEqual(planned.request?.inputs, { failed_jobs: ["unit tests"] })
  })

  it("lets a typed value win over a bound field", () => {
    const planned = plan(
      planInput(fixCi, [mr42], {
        reads: jobsDone,
        choices: { ...NO_CHOICES, inputs: { branch: "x" } },
      }),
    )
    const branch = inputOf(planned, "branch")
    assert.deepStrictEqual([branch.value, branch.source], ["x", "typed"])
  })

  it("says a definition's issues first, and still plans the rest", () => {
    const broken = { ...fixCi, issues: [{ code: "agent.instructions.empty" }] }
    const planned = plan(planInput(broken, [mr42], { reads: jobsDone }))
    assert.deepStrictEqual(needsOf(planned), ["Issues:agent.instructions.empty"])
    assert.strictEqual(inputOf(planned, "failed_jobs").state, "ready")
    assert.isNotNull(planned.placement)
    assert.isNull(planned.request)
  })

  it("does not offer an action on a kind it does not bind", () => {
    assert.deepStrictEqual(needsOf(plan(planInput(fixCi, [issue1]))), [`NotOffered:${ISSUE}`])
  })

  it("does not offer a run on the target's branch to a kind without one", () => {
    assert.deepStrictEqual(needsOf(plan(planInput(sessionBranch, [wsApi]))), [
      "NotOffered:workspace",
    ])
  })

  it("launches on one target: more is refused, and the first one's values are planned", () => {
    const two = plan(planInput(fixCi, [mr42, mrIn("43", "api")], { reads: jobsDone }))
    assert.deepStrictEqual(needsOf(two), ["TooMany:mr:1"])
    assert.strictEqual(inputOf(two, "branch").value, "feat/x")
    assert.isNull(two.request)
  })

  it("gives the target itself to an input bound to it", () => {
    const planned = plan(planInput(review, [mr42]))
    assert.deepStrictEqual(planned.needs, [])
    assert.deepStrictEqual(inputOf(planned, "mr").value, {
      kind: MR,
      id: "42",
      label: mr42.label,
    })
    assert.deepStrictEqual(
      [inputOf(planned, "mr").source, inputOf(planned, "mr").trust],
      ["target", "own"],
    )
    assert.deepStrictEqual(planned.request?.targets, { target: [mr42.ref] })
  })

  it("refuses targets in different workspaces", () => {
    assert.deepStrictEqual(needsOf(plan(planInput(here, [mr42, mr7]))), [
      "TooMany:target:1",
      "NoWorkspace:core.launch.differentWorkspaces",
    ])
  })

  const picked = (linked: ReadonlyArray<string>) =>
    snapshot(MR, "9", { workspace: { _tag: "Pick", options: ["api", "web"], linked } })

  it("takes the only linked workspace among those offered", () => {
    const planned = plan(planInput(here, [picked(["web"])]))
    assert.deepStrictEqual(planned.needs, [])
    assert.strictEqual(planned.placement?.workspace, "web")
    assert.strictEqual(inputOf(planned, "repo").value, "/code/web")
    assert.isNull(planned.request?.workspace)
  })

  it("asks for the workspace, and takes a valid choice only", () => {
    const target = picked([])
    assert.deepStrictEqual(needsOf(plan(planInput(here, [target]))), ["Workspace:api|web:"])
    const chosen = plan(planInput(here, [target], { choices: { ...NO_CHOICES, workspace: "api" } }))
    assert.deepStrictEqual(chosen.needs, [])
    assert.strictEqual(chosen.request?.workspace, "api")
    const wrong = plan(planInput(here, [target], { choices: { ...NO_CHOICES, workspace: "zzz" } }))
    assert.deepStrictEqual(needsOf(wrong), ["Workspace:api|web:"])
  })

  it("says why no workspace holds it, and waits on workspace inputs silently", () => {
    const reason = { key: "gitlab.workspace.none" }
    const nowhere = snapshot(MR, "9", { workspace: { _tag: "Nowhere", reason } })
    const planned = plan(planInput(here, [nowhere]))
    assert.deepStrictEqual(needsOf(planned), ["NoWorkspace:gitlab.workspace.none"])
    assert.strictEqual(inputOf(planned, "repo").state, "reading")
    assert.isNull(planned.placement)
  })

  it("refuses a workspace whose folder is gone", () => {
    const gone = workspaces.map((ws) => (ws.id === "api" ? { ...ws, available: false } : ws))
    const planned = plan(planInput(here, [mr42], { workspaces: gone }))
    assert.deepStrictEqual(needsOf(planned), ["NoWorkspace:core.launch.workspaceUnavailable"])
  })

  it("refuses an isolated copy of a folder that is not git", () => {
    const planned = plan(
      planInput(isolated, [wsNotes], { choices: { ...NO_CHOICES, inputs: { name: "x" } } }),
    )
    assert.deepStrictEqual(needsOf(planned), ["Checkout:core.launch.notGit"])
  })

  it("names an isolated worktree and its branch by the policy", () => {
    const planned = plan(
      planInput(isolated, [wsApi], { choices: { ...NO_CHOICES, inputs: { name: "AMP-12" } } }),
    )
    assert.deepStrictEqual(planned.placement, {
      workspace: "api",
      checkout: { _tag: "Isolated", name: "amp-12", branch: "amp-12", base: null },
      path: "/code/api/.claude/worktrees/amp-12",
    })
  })

  it("makes a git-safe branch and folder of a name in words, and refuses one that gives none", () => {
    const words = plan(
      planInput(isolated, [wsApi], {
        choices: { ...NO_CHOICES, inputs: { name: "Quick fix: the user's rounding / VAT !" } },
      }),
    )
    assert.deepStrictEqual(words.placement, {
      workspace: "api",
      checkout: {
        _tag: "Isolated",
        name: "quick-fix-the-user-s-rounding-vat",
        branch: "quick-fix-the-user-s-rounding-vat",
        base: null,
      },
      path: "/code/api/.claude/worktrees/quick-fix-the-user-s-rounding-vat",
    })
    const none = plan(
      planInput(isolated, [wsApi], { choices: { ...NO_CHOICES, inputs: { name: "!!!" } } }),
    )
    assert.isNull(none.placement)
    assert.isNull(none.request)
    // Said at the name it comes from.
    assert.deepStrictEqual(needsOf(none), ["Input:name:core.launch.noBranchName"])
  })

  it("places an isolated copy only while its switch is on", () => {
    const switched = launchable("switched", {
      inputs: [
        input("name", "string", { required: false }),
        input("isolated", "boolean", { required: false, default: false }),
      ],
      placement: { _tag: "Isolated", name: "name", when: "isolated" },
    })
    const off = plan(
      planInput(switched, [wsApi], { choices: { ...NO_CHOICES, inputs: { name: "AMP-12" } } }),
    )
    assert.deepStrictEqual(off.placement?.checkout, { _tag: "Main" })
    const on = plan(
      planInput(switched, [wsApi], {
        choices: { ...NO_CHOICES, inputs: { name: "AMP-12", isolated: true } },
      }),
    )
    assert.deepStrictEqual(on.placement?.checkout, {
      _tag: "Isolated",
      name: "amp-12",
      branch: "amp-12",
      base: null,
    })
    // On, without a name: the copy cannot be named.
    const unnamed = plan(
      planInput(switched, [wsApi], { choices: { ...NO_CHOICES, inputs: { isolated: true } } }),
    )
    assert.deepStrictEqual(needsOf(unnamed), ["Checkout:core.launch.noName"])
  })

  it("places a switched-off isolated copy in the checkout of the session it is launched from", () => {
    const switched = launchable("switched", {
      inputs: [
        input("name", "string", { required: false }),
        input("isolated", "boolean", { required: false, default: false }),
      ],
      placement: { _tag: "Isolated", name: "name", when: "isolated" },
    })
    const worktree = {
      _tag: "Existing",
      branch: "feat/z",
      path: "/code/api/.claude/worktrees/feat-z",
    } as const
    const inSession = { workspace: "api", checkout: worktree } as const
    const off = plan(
      planInput(switched, [wsApi], {
        here: inSession,
        choices: { ...NO_CHOICES, inputs: { name: "AMP-12" } },
      }),
    )
    assert.deepStrictEqual(off.placement, {
      workspace: "api",
      checkout: worktree,
      path: "/code/api/.claude/worktrees/feat-z",
    })
    // Switched on, it is the isolated copy, whatever session it is launched from.
    const on = plan(
      planInput(switched, [wsApi], {
        here: inSession,
        choices: { ...NO_CHOICES, inputs: { name: "AMP-12", isolated: true } },
      }),
    )
    assert.strictEqual(on.placement?.checkout?._tag, "Isolated")
    // Another workspace's session: the main folder, as without one.
    const elsewhere = plan(
      planInput(switched, [wsApi], {
        here: { workspace: "web", checkout: worktree },
        choices: { ...NO_CHOICES, inputs: { name: "AMP-12" } },
      }),
    )
    assert.deepStrictEqual(elsewhere.placement?.checkout, { _tag: "Main" })
  })

  it("places a launch that adopts a run in that run's folder, whatever its own placement", () => {
    const switched = launchable("switched", {
      inputs: [input("name", "string")],
      placement: { _tag: "Isolated", name: "name" },
    })
    const kept = {
      workspace: "api",
      checkout: { _tag: "Isolated", name: "fix-ci", branch: "fix-ci", base: null },
      path: "/code/api/.claude/worktrees/fix-ci",
    } as const
    const adopted = adoptedPlaceOf(kept)
    assert.deepStrictEqual(adopted.checkout, {
      _tag: "Existing",
      branch: "fix-ci",
      path: "/code/api/.claude/worktrees/fix-ci",
    })
    const trial = plan(
      planInput(switched, [wsApi], {
        adopted,
        choices: { ...NO_CHOICES, inputs: { name: "AMP-12" } },
      }),
    )
    assert.deepStrictEqual(trial.placement, { ...kept, checkout: adopted.checkout })
    // The main folder of its workspace stays the main folder.
    const main = adoptedPlaceOf({ workspace: "api", checkout: { _tag: "Main" }, path: "/code/api" })
    assert.deepStrictEqual(
      plan(
        planInput(switched, [wsApi], {
          adopted: main,
          choices: { ...NO_CHOICES, inputs: { name: "x" } },
        }),
      ).placement?.checkout,
      { _tag: "Main" },
    )
    // A run of another workspace places nothing: the launcher refuses it.
    const elsewhere = plan(
      planInput(switched, [wsApi], {
        adopted: { ...adopted, workspace: "web" },
        choices: { ...NO_CHOICES, inputs: { name: "AMP-12" } },
      }),
    )
    assert.strictEqual(elsewhere.placement?.checkout?._tag, "Isolated")
  })

  it("names every run a reuse reads, each once, and the one it adopts first", () => {
    const reuse = { run: "r1", adopt: { a: "r2", b: "r1" }, until: null, items: null }
    assert.deepStrictEqual(reusedRunsOf(reuse), ["r1", "r2"])
    assert.strictEqual(adoptedRunOf(reuse), "r2")
    assert.strictEqual(adoptedRunOf({ ...reuse, adopt: {} }), null)
    assert.strictEqual(adoptedRunOf(null), null)
  })

  it("creates the branch an input names, apart from the worktree's name, when git takes it", () => {
    const branched = launchable("branched", {
      inputs: [input("name", "string"), input("branch", "string", { required: false })],
      placement: { _tag: "Isolated", name: "name", branch: "branch" },
    })
    const named = plan(
      planInput(branched, [wsApi], {
        choices: { ...NO_CHOICES, inputs: { name: "ENG-7", branch: "camille/eng-7-retry" } },
      }),
    )
    assert.deepStrictEqual(named.placement?.checkout, {
      _tag: "Isolated",
      name: "eng-7",
      branch: "camille/eng-7-retry",
      base: null,
    })
    // Left empty: the template's, from the name.
    const empty = plan(
      planInput(branched, [wsApi], { choices: { ...NO_CHOICES, inputs: { name: "ENG-7" } } }),
    )
    assert.strictEqual(
      empty.placement?.checkout?._tag === "Isolated" ? empty.placement.checkout.branch : null,
      "eng-7",
    )
    const bad = plan(
      planInput(branched, [wsApi], {
        choices: { ...NO_CHOICES, inputs: { name: "ENG-7", branch: "a..b" } },
      }),
    )
    assert.deepStrictEqual(needsOf(bad), ["Input:branch:core.launch.badBranchName"])
  })

  it("asks for the worktree's name once, as an input", () => {
    assert.deepStrictEqual(needsOf(plan(planInput(isolated, [wsApi]))), ["Input:name:null"])
  })

  it("leaves an optional input empty and uses a required one's default", () => {
    const defaults = launchable("defaults", {
      inputs: [
        input("note", "string", { required: false }),
        input("depth", "number", { default: 2 }),
      ],
    })
    const planned = plan(planInput(defaults, [wsApi]))
    assert.deepStrictEqual(planned.needs, [])
    assert.deepStrictEqual(
      planned.inputs.map((one) => [one.name, one.state, one.source, one.value]),
      [
        ["note", "empty", "none", null],
        ["depth", "ready", "default", 2],
      ],
    )
  })

  it("says a typed value fails its type", () => {
    const numbered = launchable("numbered", { inputs: [input("n", "number")] })
    const planned = plan(
      planInput(numbered, [wsApi], { choices: { ...NO_CHOICES, inputs: { n: "abc" } } }),
    )
    assert.strictEqual(inputOf(planned, "n").state, "invalid")
    assert.deepStrictEqual(needsOf(planned), ["Input:n:core.value.notNumber"])
  })

  it("lets the person pick items of a list, and only those", () => {
    const none = plan(planInput(threads, [mr42]))
    assert.deepStrictEqual(inputOf(none, "threads").value, [])
    assert.strictEqual(inputOf(none, "threads").state, "missing")

    const some = plan(
      planInput(threads, [mr42], { choices: { ...NO_CHOICES, inputs: { threads: ["a", "c"] } } }),
    )
    assert.strictEqual(inputOf(some, "threads").state, "ready")
    assert.deepStrictEqual(some.needs, [])

    const stray = plan(
      planInput(threads, [mr42], { choices: { ...NO_CHOICES, inputs: { threads: ["a", "z"] } } }),
    )
    assert.strictEqual(inputOf(stray, "threads").state, "invalid")
    assert.deepStrictEqual(needsOf(stray), ["Input:threads:core.value.notInList"])
  })

  it("asks for a workspace when launched from nowhere, and runs in its main folder", () => {
    const plain = launchable("plain")
    assert.deepStrictEqual(needsOf(plan(planInput(plain, []))), ["Target:target:workspace"])
    const planned = plan(planInput(plain, [wsApi]))
    assert.deepStrictEqual(planned.placement, {
      workspace: "api",
      checkout: { _tag: "Main" },
      path: "/code/api",
    })
    assert.deepStrictEqual(planned.request?.targets, { target: [wsApi.ref] })
  })

  it("runs `Here` in the folder of the session it is launched from, in its workspace", () => {
    const worktree = {
      _tag: "Existing",
      branch: "feat/z",
      path: "/code/api/.claude/worktrees/feat-z",
    } as const
    const inSession = plan(
      planInput(here, [mr42], { here: { workspace: "api", checkout: worktree } }),
    )
    assert.deepStrictEqual(inSession.placement, {
      workspace: "api",
      checkout: worktree,
      path: "/code/api/.claude/worktrees/feat-z",
    })
    // Another workspace's session: its main folder, as from nowhere.
    const elsewhere = plan(
      planInput(here, [mr42], { here: { workspace: "web", checkout: worktree } }),
    )
    assert.deepStrictEqual(elsewhere.placement?.checkout, { _tag: "Main" })
    // The session moved: what would run changed.
    const main = plan(
      planInput(here, [mr42], { here: { workspace: "api", checkout: { _tag: "Main" } } }),
    )
    assert.notStrictEqual(main.seen, inSession.seen)
  })

  it("runs a new session in the worktree it is launched on", () => {
    const planned = plan(planInput(sessionNew, [wt]))
    assert.deepStrictEqual(planned.placement?.checkout, {
      _tag: "Existing",
      branch: "feat/y",
      path: "/code/api/.claude/worktrees/feat-y",
    })
    assert.strictEqual(planned.placement?.path, "/code/api/.claude/worktrees/feat-y")
  })

  it("fingerprints what will run, not what was typed", () => {
    const seen = (more: Parameters<typeof planInput>[2]) =>
      plan(planInput(fixCi, [mr42], { reads: jobsDone, ...more })).seen
    const base = seen({})
    assert.isNotNull(base)
    // Another key order of the same values.
    const reordered = {
      ...mr42,
      values: { threads: ["a", "b", "c"], project: "team/api", iid: 42 },
    }
    assert.strictEqual(plan(planInput(fixCi, [reordered], { reads: jobsDone })).seen, base)
    // Only typed values change.
    assert.strictEqual(
      seen({ choices: { ...NO_CHOICES, inputs: { branch: "one" } } }),
      seen({ choices: { ...NO_CHOICES, inputs: { branch: "other" } } }),
    )
    // A read value, the workspace, the digest.
    assert.notStrictEqual(
      seen({ reads: { [jobsKey]: { _tag: "Done", value: ["other job"] } } }),
      base,
    )
    const moved = { ...mr42, workspace: { _tag: "Found", workspace: "web" } as const }
    assert.notStrictEqual(plan(planInput(fixCi, [moved], { reads: jobsDone })).seen, base)
    assert.notStrictEqual(
      plan(planInput({ ...fixCi, digest: "other" }, [mr42], { reads: jobsDone })).seen,
      base,
    )
  })

  it("says it reads outside text, and never needs anything for it", () => {
    const bodyKey = readKeyOf({ _tag: "Field", target: issue1.ref, field: "body" })
    const read = plan(
      planInput(triage, [issue1], { reads: { [bodyKey]: { _tag: "Done", value: "Fix it" } } }),
    )
    assert.isTrue(read.readsOutside)
    assert.strictEqual(inputOf(read, "body").trust, "outside")
    assert.deepStrictEqual(read.needs, [])

    const failed = plan(
      planInput(triage, [issue1], {
        reads: { [bodyKey]: { _tag: "Failed", reason: { literal: "timeout" } } },
      }),
    )
    assert.isFalse(failed.readsOutside)
  })
})

describe("a target whose text came from outside", () => {
  it("reads its team fields as outside, and leaves its own ones be", () => {
    const titled = launchable("titled", {
      inputs: [input("title", "string"), input("iid", "number")],
      bindings: [
        {
          kind: MR,
          inputs: {
            title: { from: "target", field: "title" },
            iid: { from: "target", field: "iid" },
          },
        },
      ],
    })
    const inside = plan(planInput(titled, [mr42]))
    assert.isFalse(inside.readsOutside)
    assert.strictEqual(inputOf(inside, "title").trust, "team")
    const outside = plan(planInput(titled, [{ ...mr42, outside: true }]))
    assert.isTrue(outside.readsOutside)
    assert.strictEqual(inputOf(outside, "title").trust, "outside")
    assert.strictEqual(inputOf(outside, "iid").trust, "own")
  })
})

describe("plan, besides the table", () => {
  it("is deterministic", () => {
    const one = planInput(fixCi, [mr42], { reads: jobsDone })
    assert.deepStrictEqual(plan(one), plan(one))
  })

  it("orders needs whatever order they were found in", () => {
    const broken = { ...isolated, issues: [{ code: "x.y" }] }
    const planned = plan(planInput(broken, [wsNotes]))
    assert.deepStrictEqual(needsOf(planned), [
      "Issues:x.y",
      "Checkout:core.launch.notGit",
      "Input:name:null",
    ])
  })

  it("puts the workspace a person chose in the request only when it was used", () => {
    const planned = plan(planInput(here, [mr42], { choices: { ...NO_CHOICES, workspace: "api" } }))
    assert.strictEqual(planned.request?.workspace, "api")
    assert.strictEqual(api.id, "api")
  })
})

describe("an action for some targets of its kind only (Binding.ids)", () => {
  const forOne: Launchable = { ...here, bindings: [{ kind: MR, ids: ["42"] }] }

  it("is offered on its target", () => {
    assert.notInclude(needsOf(plan(planInput(forOne, [mr42]))), `NotOffered:${MR}`)
  })

  it("is not offered on another target of the kind, nor with it among others", () => {
    assert.deepStrictEqual(needsOf(plan(planInput(forOne, [mr7]))), [`NotOffered:${MR}`])
    assert.deepStrictEqual(needsOf(plan(planInput(forOne, [mr42, mr7]))), [`NotOffered:${MR}`])
  })
})

describe("an action restricted to some workspaces", () => {
  const onlyApi: Launchable = { ...here, workspaces: [{ repo: null, name: api.name }] }
  const mrPick = {
    ...mr42,
    workspace: { _tag: "Pick" as const, options: ["api", "web"], linked: ["web"] },
  }

  it("is offered on what belongs to them, and nowhere else", () => {
    assert.notInclude(needsOf(plan(planInput(onlyApi, [mr42]))), `NotOffered:${MR}`)
    assert.deepStrictEqual(needsOf(plan(planInput(onlyApi, [mr7]))), [`NotOffered:${MR}`])
    const [need] = plan(planInput(onlyApi, [mr7])).needs
    assert.deepStrictEqual(need?._tag === "NotOffered" ? need.only : null, [api.name])
  })

  it("takes the one it works in among those of its target, without asking", () => {
    const planned = plan(planInput(onlyApi, [mrPick]))
    assert.strictEqual(planned.placement?.workspace, "api")
    assert.notInclude(needsOf(planned).join(" "), "Workspace:")
  })

  it("never runs in another, even chosen", () => {
    const planned = plan(
      planInput(onlyApi, [mrPick], { choices: { ...NO_CHOICES, workspace: "web" } }),
    )
    assert.notStrictEqual(planned.placement?.workspace, "web")
  })

  it("launches nowhere when this machine has none of them", () => {
    const gone: Launchable = { ...onlyApi, workspaces: [{ repo: null, name: "gone" }] }
    assert.deepStrictEqual(needsOf(plan(planInput(gone, [mr42]))), [`NotOffered:${MR}`])
    assert.deepStrictEqual(needsOf(plan(planInput(gone, []))), [`NotOffered:${MR}`])
  })
})

describe("one run at a time on a target", () => {
  const exclusive: Launchable = { ...here, exclusive: true }
  const run = (id: string, status: PlanRun["status"], more: Partial<PlanRun> = {}): PlanRun => ({
    id,
    subject: exclusive.subject,
    status,
    targets: { target: [{ ...mr42.ref, label: mr42.label }] },
    ...more,
  })

  it("says Busy, with the run and the target, while a live run of it holds the target", () => {
    for (const status of ["queued", "running", "waiting", "interrupted"] as const) {
      const planned = plan(planInput(exclusive, [mr42], { runs: [run("run-1", status)] }))
      assert.deepStrictEqual(planned.needs, [
        {
          _tag: "Busy",
          run: "run-1",
          target: { kind: MR, id: "42", label: mr42.label },
        },
      ])
      assert.isNull(planned.request)
    }
  })

  it("is free once the run ended, on another target, for another subject, or when not exclusive", () => {
    const free = (input: Parameters<typeof planInput>[2], subject: Launchable = exclusive) =>
      plan(planInput(subject, [mr42], input)).needs
    for (const status of ["succeeded", "failed", "cancelled"] as const) {
      assert.deepStrictEqual(free({ runs: [run("run-1", status)] }), [])
    }
    assert.deepStrictEqual(
      free({
        runs: [run("run-1", "running", { targets: { target: [{ ...mr7.ref, label: "" }] } })],
      }),
      [],
    )
    assert.deepStrictEqual(
      free({ runs: [run("run-1", "running", { subject: fixCi.subject })] }),
      [],
    )
    assert.deepStrictEqual(free({ runs: [run("run-1", "running")] }, here), [])
    assert.deepStrictEqual(free({}), [])
  })

  it("orders Busy after a target gone and before the rest", () => {
    const planned = plan(
      planInput({ ...exclusive, issues: [{ code: "x.y" }] }, [mr42], {
        runs: [run("run-1", "running")],
      }),
    )
    assert.deepStrictEqual(needsOf(planned), ["Issues:x.y", `Busy:run-1:42`])
  })
})

describe("readKeyOf", () => {
  it("keys the read of a field by its target and its name", () => {
    assert.strictEqual(
      readKeyOf({
        _tag: "Field",
        target: { kind: "gitlab.merge_request", id: "1" },
        field: "jobs",
      }),
      "f:gitlab.merge_request:1:jobs",
    )
  })
})

describe("isGitBranchName", () => {
  it("takes the names git takes, and refuses the others", () => {
    for (const good of ["eng-7", "camille/eng-7-retry-the-webhooks", "feat/ENG-7", "v1.2"]) {
      assert.isTrue(isGitBranchName(good), good)
    }
    for (const bad of [
      "",
      "-x",
      "a..b",
      "a b",
      "a~1",
      "a:b",
      "x/",
      "x.lock",
      "a/.b",
      "@",
      "a\u0001",
    ]) {
      assert.isFalse(isGitBranchName(bad), bad)
    }
  })
})
