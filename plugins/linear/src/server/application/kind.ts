import { TargetMissing, TargetUnreachable, type Workspace, type WorkspaceChoice } from "@daive/sdk/contracts"
import { Catalog, PluginSettings, type TargetKind, targetKind } from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import { LinearMessages as M } from "../../messages.ts"
import {
  ISSUE_KIND,
  type Issue,
  issueRoute,
  parseIssueUrl,
  parseKey,
  STAGES,
  STATE_TYPES,
  stageOf,
} from "../../shared/index.ts"
import { issueOfRow } from "../domain/issue.ts"
import { readSettings } from "./settings.ts"
import type { Sync } from "./sync.ts"

/**
 * The issue kind of the catalog: a kind of the plugin's store, whose targets are the open issues
 * of the copy (the core publishes them itself). Its stages are what Linear says (`stageOf`). Its
 * branch, its links, its folder rules and its `Start` come with the next steps.
 */

/** The kind's name in the plugin; the core says `linear.issue`. */
export const ISSUE = "issue"

const PRIORITY_NAMES = ["none", "urgent", "high", "medium", "low"] as const

/**
 * Where an issue runs, until the folder rules (12.p5): the only workspace there is, else the
 * person picks one.
 */
export const workspaceFor = (_issue: Issue, workspaces: ReadonlyArray<Workspace>): WorkspaceChoice => {
  const available = workspaces.filter((one) => one.available)
  const only = available.length === 1 ? available[0] : undefined
  return only === undefined
    ? { _tag: "Pick", options: available.map((one) => one.id), linked: [] }
    : { _tag: "Found", workspace: only.id }
}

/** The cheap values of an issue: what the list already holds. */
export const valuesOf = (issue: Issue) => ({
  key: issue.key,
  team: issue.team.key,
  state: issue.state.name,
  state_type: issue.state.type,
  priority: PRIORITY_NAMES[issue.priority],
  assignee: issue.assignee?.handle ?? null,
  labels: issue.labels.map((label) => label.name),
  cycle: issue.cycle?.number ?? null,
  project: issue.project?.name ?? null,
  parent: issue.parent?.key ?? null,
  estimate: issue.estimate,
  due_date: issue.dueDate,
  branch_name: issue.branchName === "" ? null : issue.branchName,
  updated_at: issue.updatedAt,
})

export const issueKind = (input: {
  readonly sync: Sync
  /** The keys of the teams whose people write from outside, now. */
  readonly outsideTeams: () => ReadonlyArray<string>
  /** The keys of the teams the copy knows, now. */
  readonly knownTeams: () => ReadonlyArray<string>
}): TargetKind<Issue> => {
  const { sync } = input
  const missing = (id: string) =>
    new TargetMissing({ ref: { kind: ISSUE_KIND, id }, message: M.text("kind.missing") })
  return targetKind<Issue>({
    kind: ISSUE,
    store: { query: { kind: ISSUE, where: { open: true } }, entityOf: issueOfRow },
    label: M.text("kind.issue"),
    plural: M.text("kind.issues"),
    modelName: "issue",
    // Titles and descriptions are written by colleagues.
    trust: "team",
    fields: {
      key: {
        type: "string",
        label: M.text("field.key"),
        description: "Its key in Linear, e.g. ENG-7.",
        trust: "own",
      },
      team: {
        type: "string",
        label: M.text("field.team"),
        description: "The key of its team, e.g. ENG.",
        trust: "own",
      },
      state: {
        type: "string",
        label: M.text("field.state"),
        description: "The name of its state in its team, e.g. In Progress.",
        trust: "team",
      },
      state_type: {
        type: { choice: [...STATE_TYPES] },
        label: M.text("field.stateType"),
        description: "The type of its state.",
        trust: "own",
      },
      priority: {
        type: { choice: [...PRIORITY_NAMES] },
        label: M.text("field.priority"),
        description: "Its priority.",
        trust: "own",
      },
      assignee: {
        type: "string",
        label: M.text("field.assignee"),
        description: "The display name of who it is assigned to, or null.",
        trust: "team",
      },
      labels: {
        type: { list: "string" },
        label: M.text("field.labels"),
        description: "The names of its labels.",
        trust: "team",
      },
      cycle: {
        type: "number",
        label: M.text("field.cycle"),
        description: "The number of its cycle, or null.",
        trust: "own",
      },
      project: {
        type: "string",
        label: M.text("field.project"),
        description: "The name of its project, or null.",
        trust: "team",
      },
      parent: {
        type: "string",
        label: M.text("field.parent"),
        description: "The key of its parent issue, or null.",
        trust: "own",
      },
      estimate: {
        type: "number",
        label: M.text("field.estimate"),
        description: "Its estimate in points, or null.",
        trust: "own",
      },
      due_date: {
        type: "date",
        label: M.text("field.dueDate"),
        description: "When it is due, or null.",
        trust: "own",
      },
      branch_name: {
        type: "branch",
        label: M.text("field.branchName"),
        description: "The branch Linear proposes for it, or null.",
        trust: "team",
      },
      updated_at: {
        type: "date",
        label: M.text("field.updatedAt"),
        description: "When it last changed in Linear.",
        trust: "own",
      },
      description: {
        type: "markdown",
        label: M.text("field.description"),
        description: "Its description, as its author wrote it.",
        trust: "team",
        // The copy keeps it: no read of Linear, and no weight on every snapshot.
        read: (issue) => Effect.succeed(issue.description),
      },
    },
    stages: STAGES.map((stage) => ({ ...stage })),
    identify: (issue) => ({
      id: issue.id,
      label: issue.key,
      title: issue.title,
      url: issue.url,
      href: issueRoute(issue.key),
      // Default names are keys, never titles.
      name: issue.key,
    }),
    values: valuesOf,
    stagesOf: (issue) => {
      const stage = stageOf(issue)
      return stage === null ? [] : [stage]
    },
    outside: (issue) => input.outsideTeams().includes(issue.team.key),
    resolve: (id) =>
      Effect.gen(function* () {
        const held = yield* sync.byId(id)
        if (held !== null) return held
        const read = yield* sync
          .read(id)
          .pipe(Effect.mapError(() => new TargetUnreachable({ message: M.text("kind.unreachable") })))
        return read ?? (yield* missing(id))
      }),
    // Asks Linear nothing: a key of a team the copy does not know is no issue of mine.
    parse: (text) =>
      Effect.gen(function* () {
        const found = parseKey(text) ?? parseIssueUrl(text)
        if (found === null || !input.knownTeams().includes(found.team)) return null
        const issue = yield* sync.byKey(found.key)
        return issue === null ? null : { kind: ISSUE_KIND, id: issue.id }
      }),
    workspaceFor,
    refresh: () => sync.source.refresh(),
  })
}

/** Registers the issue kind for as long as the plugin is loaded; what it reads is kept current. */
export const registerKind = (input: { readonly sync: Sync }) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const settings = yield* PluginSettings
    const withSettings = Effect.provideService(PluginSettings, settings)
    const upper = (keys: ReadonlyArray<string>) => keys.map((key) => key.toUpperCase())
    let outside = upper((yield* withSettings(readSettings)).outsideTeams)
    let known: ReadonlyArray<string> = yield* input.sync.knownTeams
    yield* settings.changes.pipe(
      Stream.runForEach(() =>
        Effect.map(withSettings(readSettings), (read) => {
          outside = upper(read.outsideTeams)
        }),
      ),
      Effect.forkScoped,
    )
    yield* input.sync.state.pipe(
      Stream.runForEach(() =>
        Effect.map(input.sync.knownTeams, (keys) => {
          known = keys
        }),
      ),
      Effect.forkScoped,
    )
    yield* catalog.registerTargetKind(
      issueKind({ sync: input.sync, outsideTeams: () => outside, knownTeams: () => known }),
    )
  })
