import {
  FieldReadFailed,
  type TargetGroup,
  TargetMissing,
  TargetUnreachable,
} from "@daive/sdk/contracts"
import {
  Catalog,
  type LinkDecl,
  PluginSettings,
  Store,
  type TargetKind,
  targetKind,
} from "@daive/sdk/server"
import { Clock, Effect, Exit, Scope, Semaphore, Stream } from "effect"
import { LinearMessages as M } from "../../messages.ts"
import {
  dayOf,
  fieldsOfIssue,
  ISSUE_KIND,
  type Issue,
  issueRoute,
  keysIn,
  type LinearView,
  parseIssueUrl,
  parseKey,
  STAGES,
  STATE_TYPES,
  stageOf,
} from "../../shared/index.ts"
import { issueOfRow } from "../domain/issue.ts"
import type { Folders } from "./folders.ts"
import type { Issues } from "./issues.ts"
import { readSettings } from "./settings.ts"
import type { Sync } from "./sync.ts"
import { type Following, issueViewOf, MINE_VIEW, type Views, viewInfoOf } from "./views.ts"

/**
 * The issue kind of the catalog: a kind of the plugin's store, whose targets are the open issues
 * of the copy (the core publishes them itself). Its stages are what Linear says (`stageOf`). Its
 * branch is the one Linear proposes; `Start` is the core's isolated session on it, from the
 * branch of the open issue that blocks it, in the folder its rules name. Its links: its parent,
 * its blockers and, when it is mine or in a project or a view a space of mine follows, its
 * attachments (a merge request's address, which the kind that owns it recognizes), all certain;
 * and the issues a branch names by their keys (`mentions`),
 * which the core links as guessed.
 */

/** The relations of an issue to what it links. */
export const RELATIONS = {
  attachment: "linear.attachment",
  parent: "linear.parent",
  blockedBy: "linear.blocked_by",
} as const

/**
 * What an issue links, all certain: its attachments by their address when it is mine or `followed`
 * by a space of mine (someone else's attachments are not my work otherwise), its parent and its
 * blockers by target. Pure.
 */
export const linksOf = (issue: Issue, followed = false): ReadonlyArray<LinkDecl> => [
  ...(issue.mine || followed
    ? issue.attachments.map(
        (one): LinkDecl => ({
          relation: RELATIONS.attachment,
          to: { reference: one.url },
          certainty: "certain",
        }),
      )
    : []),
  ...(issue.parent === null
    ? []
    : [
        {
          relation: RELATIONS.parent,
          to: { ref: { kind: ISSUE_KIND, id: issue.parent.id } },
          certainty: "certain",
        } satisfies LinkDecl,
      ]),
  ...issue.blockers.map(
    (one): LinkDecl => ({
      relation: RELATIONS.blockedBy,
      to: { ref: { kind: ISSUE_KIND, id: one.id } },
      certainty: "certain",
    }),
  ),
]

/**
 * What names a view saved in Linear among the groups a space may follow, beside the projects: its
 * id is Linear's, which no view of the catalog may have.
 */
const LINEAR_VIEW = "view:"

/** The views saved in Linear among `groups`, by their id there. */
const linearViewsIn = (groups: ReadonlyArray<string>): ReadonlyArray<string> =>
  groups.flatMap((group) =>
    group.startsWith(LINEAR_VIEW) ? [group.slice(LINEAR_VIEW.length)] : [],
  )

/** The kind's name in the plugin; the core says `linear.issue`. */
export const ISSUE = "issue"

const PRIORITY_NAMES = ["none", "urgent", "high", "medium", "low"] as const

/** The branch an issue's work goes on: the one Linear proposes, else its key. */
export const branchOf = (issue: Pick<Issue, "branchName" | "key">): string =>
  issue.branchName === "" ? issue.key.toLowerCase() : issue.branchName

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
  readonly folders: Folders
  readonly issues: Issues
  /** The keys of the teams whose people write from outside, now. */
  readonly outsideTeams: () => ReadonlyArray<string>
  /** The keys of the teams the copy knows, now. */
  readonly knownTeams: () => ReadonlyArray<string>
  /** The id of the issue of the copy whose key is `key`, now; `null` when it holds none. */
  readonly idOfKey: (key: string) => string | null
  readonly views: Views
  readonly following: Following
  /** My handle in Linear, now, for `assignee:me`. */
  readonly me: () => string | null
  /** Now, epoch ms. */
  readonly now: () => number
  /** The projects of the copy, by name, at once and then on every change. */
  readonly projects: Stream.Stream<ReadonlyArray<TargetGroup>>
  /** The views saved in Linear, at once and then on every change. */
  readonly linearViews: Stream.Stream<ReadonlyArray<LinearView>>
  /** Keeps reading what these views of Linear hold, and no other for a space. */
  readonly followLinearViews: (ids: ReadonlyArray<string>) => Effect.Effect<void>
}): TargetKind<Issue> => {
  const { sync } = input
  const missing = (id: string) =>
    new TargetMissing({ ref: { kind: ISSUE_KIND, id }, message: M.text("kind.missing") })
  /** What my spaces follow: whole projects, views and issues. The copy holds them all already. */
  let followed: {
    readonly groups: ReadonlySet<string>
    readonly views: ReadonlySet<string>
    readonly issues: ReadonlySet<string>
  } = { groups: new Set(), views: new Set(), issues: new Set() }
  const linearViewsWith = (issue: Issue) => input.following.current().get(issue.id) ?? []
  /** What a space may follow it by: its project, and the views of Linear that hold it. */
  const groupsOf = (issue: Issue) => [
    ...(issue.project === null ? [] : [issue.project.id]),
    ...linearViewsWith(issue).map((id) => `${LINEAR_VIEW}${id}`),
  ]
  // The views list open issues only.
  const viewsOf = (issue: Issue): ReadonlyArray<string> => {
    if (stageOf(issue) === null) return []
    const mine = issue.mine ? [MINE_VIEW.id] : []
    // No view of mine: nothing to read of the issue.
    if (input.views.current().length === 0) return mine
    const context = { linearViews: linearViewsWith(issue), today: dayOf(input.now()) }
    return [...mine, ...input.views.idsOf(fieldsOfIssue(issue, context), input.me())]
  }
  /** What the views of Linear hold changed: which views and groups an issue is in is read again. */
  const membership = input.following.membership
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
      base_branch: {
        type: "branch",
        label: M.text("field.baseBranch"),
        description:
          "The branch its work starts from: the branch of the open issue that blocks it, else null (the default branch).",
        trust: "own",
        // Read when it starts, so always as things are: the blocker's last run, its worktrees.
        read: (issue) =>
          Effect.map(input.folders.startsFrom(issue), (from) => from?.branch ?? null),
      },
      comments: {
        type: "markdown",
        label: M.text("field.comments"),
        description: "Its last comments, read from Linear when it starts.",
        trust: "team",
        read: (issue) =>
          input.issues
            .commentsText(issue)
            .pipe(
              Effect.catch((failed) =>
                Effect.fail(new FieldReadFailed({ message: failed.message })),
              ),
            ),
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
    branchOf,
    links: (issue) =>
      linksOf(
        issue,
        followed.issues.has(issue.id) ||
          groupsOf(issue).some((group) => followed.groups.has(group)) ||
          (followed.views.size > 0 && viewsOf(issue).some((view) => followed.views.has(view))),
      ),
    groups: {
      label: M.text("field.project"),
      plural: M.text("kind.projects"),
      offered: Stream.zipLatestAll(input.projects, input.linearViews, membership).pipe(
        Stream.map(([projects, views]) => [
          ...projects,
          ...views.map(
            (view): TargetGroup => ({
              id: `${LINEAR_VIEW}${view.id}`,
              label: view.name,
              as: M.text("kind.linearView"),
              note: M.text("kind.linearViewNote"),
            }),
          ),
        ]),
      ),
      of: groupsOf,
    },
    whoOf: (issue) => issue.assignee?.handle ?? null,
    follow: ({ groups, views, targets }) =>
      Effect.suspend(() => {
        followed = {
          groups: new Set(groups),
          views: new Set(views),
          issues: new Set(targets.map(({ id }) => id)),
        }
        return input.followLinearViews(linearViewsIn(groups))
      }),
    // Pure: the keys of the teams the copy knows, found in the branch, as the copy holds them.
    mentions: (branch) =>
      keysIn(branch, input.knownTeams()).flatMap((key) => {
        const id = input.idOfKey(key)
        return id === null ? [] : [id]
      }),
    hints: () => ({ base_branch: M.text("hint.baseBranch") }),
    bindings: [
      {
        action: { kind: "session", name: "isolated" },
        binding: {
          inputs: {
            name: { from: "target", field: "name" },
            base: { from: "target", field: "base_branch" },
          },
          recommendAt: ["ready"],
          placement: { _tag: "Isolated", name: "name", base: "base", branch: "target" },
          label: M.text("start.label"),
        },
      },
    ],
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
          .pipe(
            Effect.mapError(() => new TargetUnreachable({ message: M.text("kind.unreachable") })),
          )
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
    workspaceFor: (issue, workspaces) => input.folders.choiceOf(issue, workspaces).choice,
    refresh: () => sync.source.refresh(),
    views: [MINE_VIEW],
    addedViews: Stream.zipLatest(input.views.changes, membership).pipe(
      Stream.map(([made]) => made.map((one) => viewInfoOf(issueViewOf(one.made)))),
    ),
    viewsOf,
  })
}

/** Registers the issue kind for as long as the plugin is loaded; what it reads is kept current. */
export const registerKind = (input: {
  readonly sync: Sync
  readonly folders: Folders
  readonly issues: Issues
  readonly views: Views
  readonly following: Following
}) =>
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
    let me: string | null = yield* input.sync.myHandle
    yield* input.sync.state.pipe(
      Stream.runForEach((state) =>
        Effect.sync(() => {
          if (state._tag === "Ready" && state.me !== null) me = state.me.handle
        }),
      ),
      Effect.forkScoped,
    )
    // The copy's keys, by key: what a branch names. Read from the rows' own key, nothing decoded.
    const store = yield* Store
    let ids: ReadonlyMap<string, string> = new Map()
    yield* store.watch({ kind: ISSUE }).pipe(
      Stream.runForEach((rows) =>
        Effect.sync(() => {
          ids = new Map(
            rows.flatMap((row) =>
              typeof row.data.key === "string" ? [[row.data.key, String(row.id)] as const] : [],
            ),
          )
        }),
      ),
      Effect.forkScoped,
    )
    const projects = store
      .watch({ kind: "project" })
      .pipe(
        Stream.map((rows) =>
          rows
            .flatMap((row) =>
              typeof row.data.name === "string"
                ? [{ id: String(row.id), label: row.data.name }]
                : [],
            )
            .toSorted((a, b) => a.label.localeCompare(b.label)),
        ),
      )
    const linearViews = input.sync.state.pipe(
      Stream.map((state) => (state._tag === "Ready" ? state.linearViews : [])),
      Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
    )
    // The views of Linear my spaces follow, held by a scope of their own: the new ones open before
    // the others close, so that one still followed is not read whole again.
    let held: { readonly ids: string; readonly scope: Scope.Closeable } | null = null
    yield* Effect.addFinalizer((exit) =>
      held === null ? Effect.void : Scope.close(held.scope, exit),
    )
    const following = yield* Semaphore.make(1)
    const followLinearViews = (ids: ReadonlyArray<string>) =>
      Effect.gen(function* () {
        const before = held
        if ((before?.ids ?? "") === ids.join()) return
        const scope = yield* Scope.make()
        yield* Scope.provide(input.following.watch(ids), scope)
        held = { ids: ids.join(), scope }
        if (before !== null) yield* Scope.close(before.scope, Exit.void)
      }).pipe(following.withPermits(1), Effect.uninterruptible)
    const clock = yield* Clock.Clock
    yield* catalog.registerTargetKind(
      issueKind({
        sync: input.sync,
        folders: input.folders,
        issues: input.issues,
        outsideTeams: () => outside,
        knownTeams: () => known,
        idOfKey: (key) => ids.get(key) ?? null,
        views: input.views,
        following: input.following,
        me: () => me,
        now: () => clock.currentTimeMillisUnsafe(),
        projects,
        linearViews,
        followLinearViews,
      }),
    )
  })
