/**
 * The fixtures of the planner's, the menu's and the issues' tests: kinds, workspaces, snapshots
 * and launchables. Test-only; nothing outside `*.test.ts` imports it.
 */
import type { Binding, Launchable } from "../actions/Action.ts"
import type { InputSpec } from "../actions/Specs.ts"
import {
  builtinFields,
  type FieldInfo,
  type TargetKindInfo,
  type TargetSnapshot,
} from "../targets/Target.ts"
import type { FieldType } from "../values/FieldType.ts"
import { literal } from "../values/Text.ts"
import type { Trust } from "../values/Trust.ts"
import type { Value } from "../values/Value.ts"
import type { WorkspaceChoice } from "../workspaces/Placement.ts"
import { DEFAULT_WORKTREE_RECIPE } from "../workspaces/Recipe.ts"
import type { Workspace } from "../workspaces/Workspace.ts"
import { DEFAULT_RADAR_POLICY } from "../workspaces/Workspace.ts"
import { type Choices, NO_CHOICES, type PlanInput } from "./Launch.ts"

const field = (name: string, type: FieldType, trust: Trust = "own", lazy = false): FieldInfo => ({
  name,
  type,
  label: literal(name),
  description: name,
  trust,
  lazy,
  builtin: false,
})

const kindInfo = (
  kind: string,
  fields: ReadonlyArray<FieldInfo>,
  hasBranch: boolean,
  stages: ReadonlyArray<string> = [],
): TargetKindInfo => ({
  kind,
  plugin: kind.includes(".") ? (kind.split(".")[0] ?? kind) : "core",
  label: literal(kind),
  plural: literal(kind),
  fields: [...builtinFields("team"), ...fields],
  stages: stages.map((id) => ({
    id,
    label: literal(id),
    rule: literal(id),
    tone: "neutral" as const,
  })),
  hasBranch,
  parses: false,
  events: [],
  views: [],
})

export const MR = "gitlab.merge_request"
export const WS = "workspace"
export const WT = "worktree"
export const ISSUE = "tracker.issue"

export const kinds: ReadonlyArray<TargetKindInfo> = [
  kindInfo(
    MR,
    [
      field("iid", "number"),
      field("project", "string"),
      field("failed_jobs", { list: "text" }, "team", true),
      field("threads", { list: "string" }, "team"),
    ],
    true,
    ["ci_failed", "review"],
  ),
  kindInfo(WS, [], false),
  kindInfo(WT, [], true),
  kindInfo(ISSUE, [field("body", "markdown", "outside", true)], false),
]

const workspace = (id: string, kind: "git" | "folder", available = true): Workspace => ({
  id,
  name: id,
  path: `/code/${id}`,
  kind,
  remote: null,
  defaultBranch: kind === "git" ? "main" : null,
  available,
  worktrees: { root: ".claude/worktrees", branch: "{name|lower}" },
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
})

export const api = workspace("api", "git")
export const web = workspace("web", "git")
export const notes = workspace("notes", "folder")
export const workspaces: ReadonlyArray<Workspace> = [api, web, notes]

export const snapshot = (
  kind: string,
  id: string,
  options: {
    readonly workspace?: WorkspaceChoice
    readonly branch?: string | null
    readonly values?: Readonly<Record<string, Value>>
    readonly stages?: ReadonlyArray<string>
    readonly name?: string
  } = {},
): TargetSnapshot => ({
  ref: { kind, id },
  label: `${kind}:${id}`,
  title: `Title of ${id}`,
  url: null,
  href: null,
  stages: options.stages ?? [],
  name: options.name ?? id,
  branch: options.branch ?? null,
  values: options.values ?? {},
  workspace: options.workspace ?? { _tag: "Found", workspace: "api" },
  readAt: 0,
})

export const mrIn = (id: string, ws: string, stages: ReadonlyArray<string> = []) =>
  snapshot(MR, id, {
    workspace: { _tag: "Found", workspace: ws },
    branch: `feat/${id}`,
    values: { iid: Number(id), project: "team/api", threads: ["a", "b", "c"] },
    stages,
  })

export const mr42 = snapshot(MR, "42", {
  workspace: { _tag: "Found", workspace: "api" },
  branch: "feat/x",
  values: { iid: 42, project: "team/api", threads: ["a", "b", "c"] },
  stages: ["ci_failed"],
})
export const mr7 = mrIn("7", "web")
export const wt = snapshot(WT, "api:feat-y", {
  workspace: {
    _tag: "Found",
    workspace: "api",
    checkout: { _tag: "Existing", branch: "feat/y", path: "/code/api/.claude/worktrees/feat-y" },
  },
  branch: "feat/y",
})
export const wsApi = snapshot(WS, "api")
export const wsNotes = snapshot(WS, "notes", { workspace: { _tag: "Found", workspace: "notes" } })
export const issue1 = snapshot(ISSUE, "T-1", { workspace: { _tag: "Found", workspace: "api" } })

export const input = (
  name: string,
  type: FieldType,
  options: Partial<InputSpec> = {},
): InputSpec => ({
  name,
  type,
  label: literal(name),
  ...options,
})

export const launchable = (
  name: string,
  options: Partial<Launchable> & { readonly bindings?: ReadonlyArray<Binding> } = {},
): Launchable => ({
  subject: { kind: "agent", name },
  digest: `digest-${name}`,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [],
  placement: { _tag: "Here" },
  effects: "local",
  issues: [],
  ...options,
})

export const fixCi = launchable("fix-ci", {
  inputs: [input("failed_jobs", { list: "text" }), input("branch", "branch")],
  bindings: [
    {
      kind: MR,
      role: "mr",
      inputs: {
        failed_jobs: { from: "target", field: "failed_jobs" },
        branch: { from: "target", field: "branch" },
      },
      recommendAt: ["ci_failed"],
    },
  ],
  placement: { _tag: "TargetBranch" },
})

export const threads = launchable("threads", {
  inputs: [input("threads", { list: "string" })],
  bindings: [{ kind: MR, inputs: { threads: { from: "target", field: "threads", pick: true } } }],
})

/** Launched on a merge request, which fills an input as itself. */
export const review = launchable("review", {
  inputs: [input("mr", { target: MR })],
  bindings: [{ kind: MR, inputs: { mr: { from: "target" } } }],
})

/** Launched on a merge request, here, with the workspace's path as an input. */
export const here = launchable("here", {
  inputs: [input("repo", "path")],
  bindings: [{ kind: MR, inputs: { repo: { from: "workspace", field: "path" } } }],
})

export const isolated = launchable("isolated", {
  inputs: [input("name", "string")],
  placement: { _tag: "Isolated", name: "name" },
})

export const triage = launchable("triage", {
  inputs: [input("body", "markdown", { required: false })],
  bindings: [{ kind: ISSUE, inputs: { body: { from: "target", field: "body" } } }],
})

/** The core's "Session on its branch" and "New session". */
export const sessionBranch: Launchable = {
  ...launchable("branch", { bindings: [{ kind: "*" }], placement: { _tag: "TargetBranch" } }),
  subject: { kind: "session", name: "branch" },
}
export const sessionNew: Launchable = {
  ...launchable("new", { bindings: [{ kind: "*" }] }),
  subject: { kind: "session", name: "new" },
}

export const launchables: ReadonlyArray<Launchable> = [
  fixCi,
  threads,
  review,
  here,
  isolated,
  triage,
  sessionBranch,
  sessionNew,
]

/** A plan's input: `subject` on `targets`, with the fixtures around. */
export const planInput = (
  subject: Launchable,
  targets: ReadonlyArray<TargetSnapshot>,
  more: Partial<PlanInput> & { readonly choices?: Choices } = {},
): PlanInput => ({
  launchable: subject,
  targets,
  kinds,
  workspaces,
  reads: {},
  choices: NO_CHOICES,
  ...more,
})
