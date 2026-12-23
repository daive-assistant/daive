import {
  type Checkout,
  type CheckoutDiff,
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  type RadarPolicy,
  Refused,
  remotePathOf,
  type Workspace,
  type WorkspaceGit,
  type WorkspacePlacement,
  WorkspacesMessages,
  type WorktreePolicy,
  type WorktreeRecipe,
  worktreePathFor,
} from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  Schedule,
  Stream,
  SubscriptionRef,
} from "effect"
import { Confinement } from "../../platform/index.ts"
import { workspaceIdOf } from "../domain/slug.ts"
import { NAME_AT_MOST, type WorkspaceRecord } from "../domain/workspacesFile.ts"
import { policyIssues } from "../domain/worktreePolicy.ts"
import { GIT_POLL, GitReads } from "./GitReads.ts"
import { radarIssues } from "./radarIssues.ts"
import { recipeIssues } from "./recipeIssues.ts"
import { refused } from "./refusals.ts"
import { WorkspaceRecords } from "./WorkspaceRecords.ts"
import { type PlaceContext, WorktreePreparation } from "./WorktreePreparation.ts"
import { Worktrees } from "./Worktrees.ts"

/** What `UpdateWorkspace` may change. */
export interface WorkspacePatch {
  readonly name?: string
  readonly worktrees?: WorktreePolicy
  readonly recipe?: WorktreeRecipe
  readonly radar?: RadarPolicy
}

/** A checkout made real: its workspace, its checkout and its folder. */
export type PlacedCheckout = WorkspacePlacement

/** How often the workspaces are looked at again: folder there, remote, default branch. */
const RECHECK = "15 seconds"

/**
 * How often their folders alone are looked at (a `stat` each): a folder renamed or brought back
 * shows within this, not at the next full look.
 */
const FOLDER_CHECK = "2 seconds"

const same = <A>(a: A, b: A) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The workspaces of this Daive, kept in `workspaces.json` v1 and shown with
 * what git says now (never stored): whether the folder is there, its remote, its default branch.
 */
export class Workspaces extends Context.Service<
  Workspaces,
  {
    readonly list: Effect.Effect<ReadonlyArray<Workspace>>
    /** Every workspace read now rather than at the last look; the list and its watchers follow. */
    readonly recheck: Effect.Effect<ReadonlyArray<Workspace>>
    readonly changes: Stream.Stream<ReadonlyArray<Workspace>>
    readonly get: (id: string) => Effect.Effect<Workspace, Refused>
    readonly add: (input: {
      readonly path: string
      readonly name?: string
    }) => Effect.Effect<Workspace, Refused>
    /** Name, worktree policy, worktree recipe, radar policy. */
    readonly update: (id: string, patch: WorkspacePatch) => Effect.Effect<Workspace, Refused>
    /** Forgets it; never touches the folder. */
    readonly remove: (id: string) => Effect.Effect<void, Refused>
    /** By the path of their remote: "team/api". */
    readonly byRemote: (remotePath: string) => Effect.Effect<ReadonlyArray<Workspace>>
    /**
     * Makes a checkout real: the one way to create a worktree. Then prepares a worktree Daive made
     * when it needs it, as `context` allows (never the workspace's own folder). `context` is
     * required: a caller that forgets it must not pass for me.
     */
    readonly place: (
      workspace: string,
      checkout: Checkout,
      context: PlaceContext,
    ) => Effect.Effect<PlacedCheckout, Refused>
    /** Its main checkout's status and its other worktrees, read now. */
    readonly git: (id: string) => Effect.Effect<WorkspaceGit, Refused>
    /** The changes of its own folder (`branch: null`) or of its worktree on `branch`. Bounded. */
    readonly diff: (id: string, branch: string | null) => Effect.Effect<CheckoutDiff, Refused>
    /** `git`, read again every 5 s and when a worktree is made or removed; sent when it changes. */
    readonly watchGit: (id: string) => Stream.Stream<WorkspaceGit, Refused>
  }
>()("@daive/core/server/workspaces/Workspaces") {
  static readonly layer = Layer.effect(
    Workspaces,
    Effect.gen(function* () {
      const records = yield* WorkspaceRecords
      const reads = yield* GitReads
      const worktrees = yield* Worktrees
      const preparation = yield* WorktreePreparation
      const childEnv = yield* ChildEnv
      const confinement = yield* Confinement
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path

      const isFolder = (target: string) =>
        fs.stat(target).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.orElseSucceed(() => false),
        )

      /** Whether each workspace's folder was there at the last look, by id. */
      const present = new Map<string, boolean>()

      /** The workspace of `record`, with what its folder and git say now. */
      const workspaceOf = (record: WorkspaceRecord): Effect.Effect<Workspace> =>
        Effect.gen(function* () {
          const there = yield* isFolder(record.path)
          present.set(record.id, there)
          const facts = there
            ? yield* reads.facts(record.path)
            : { repository: false, remote: null, defaultBranch: null }
          return {
            id: record.id,
            name: record.name,
            path: record.path,
            kind: record.kind,
            remote: facts.remote,
            defaultBranch: facts.defaultBranch,
            available: there && (record.kind === "folder" || facts.repository),
            worktrees: record.worktrees,
            recipe: record.recipe ?? DEFAULT_WORKTREE_RECIPE,
            radar: record.radar ?? DEFAULT_RADAR_POLICY,
            addedAt: record.addedAt,
          }
        })

      const live = yield* SubscriptionRef.make<ReadonlyArray<Workspace>>([])
      const refresh = Effect.gen(function* () {
        const next = yield* Effect.forEach(yield* records.all, workspaceOf, { concurrency: 4 })
        const current = yield* SubscriptionRef.get(live)
        if (!same(current, next)) yield* SubscriptionRef.set(live, next)
        return next
      })
      /** Whether a folder appeared or went since the last look. */
      const foldersMoved = Effect.gen(function* () {
        for (const record of yield* records.all) {
          if ((yield* isFolder(record.path)) !== present.get(record.id)) return true
        }
        return false
      })

      yield* refresh
      yield* Effect.forkScoped(
        Stream.runForEach(
          Stream.merge(
            Stream.map(records.changes, () => undefined),
            Stream.fromEffectSchedule(Effect.void, Schedule.spaced(RECHECK)),
          ),
          () => refresh,
        ),
      )
      yield* Effect.forkScoped(
        Effect.repeat(
          Effect.flatMap(foldersMoved, (moved) => (moved ? Effect.asVoid(refresh) : Effect.void)),
          Schedule.spaced(FOLDER_CHECK),
        ),
      )

      const get = Effect.fn("workspaces.Workspaces.get")((id: string) =>
        Effect.flatMap(SubscriptionRef.get(live), (all) => {
          const found = all.find((workspace) => workspace.id === id)
          return found === undefined
            ? Effect.fail(refused(WorkspacesMessages.text("unknown", { id })))
            : Effect.succeed(found)
        }),
      )

      /** The workspace `id`, read now rather than from the last look. */
      const fresh = (id: string) => Effect.flatMap(records.get(id), workspaceOf)

      const nameIssue = (name: string) =>
        name === ""
          ? WorkspacesMessages.text("nameEmpty")
          : name.length > NAME_AT_MOST
            ? WorkspacesMessages.text("nameTooLong", { max: NAME_AT_MOST })
            : null

      const add = Effect.fn("workspaces.Workspaces.add")(
        (input: { readonly path: string; readonly name?: string }) =>
          Effect.gen(function* () {
            const given = input.path.trim()
            const home = childEnv.base.HOME ?? "/"
            const expanded =
              given === "~"
                ? home
                : given.startsWith("~/")
                  ? path.join(home, given.slice(2))
                  : given
            if (!path.isAbsolute(expanded)) {
              return yield* refused(WorkspacesMessages.text("pathRelative"), "path")
            }
            const info = yield* fs
              .stat(expanded)
              .pipe(
                Effect.mapError((error) =>
                  refused(
                    WorkspacesMessages.text(
                      error.reason._tag === "PermissionDenied" ? "unreadable" : "pathMissing",
                    ),
                    "path",
                  ),
                ),
              )
            if (info.type !== "Directory") {
              return yield* refused(WorkspacesMessages.text("notFolder"), "path")
            }
            const real = yield* fs
              .realPath(expanded)
              .pipe(Effect.mapError(() => refused(WorkspacesMessages.text("unreadable"), "path")))
            yield* confinement
              .check(real)
              .pipe(Effect.mapError((error) => refused(error.message, "path")))
            yield* fs
              .readDirectory(real)
              .pipe(Effect.mapError(() => refused(WorkspacesMessages.text("unreadable"), "path")))
            const name = (input.name ?? path.basename(real)).trim()
            const issue = nameIssue(name)
            if (issue !== null) return yield* refused(issue, "name")
            const facts = yield* reads.facts(real)
            const addedAt = yield* Clock.currentTimeMillis
            const record = yield* records.change((current) => {
              const existing = current.find((it) => it.path === real)
              if (existing !== undefined) {
                return Effect.fail(
                  refused(WorkspacesMessages.text("alreadyAdded", { name: existing.name }), "path"),
                )
              }
              const made: WorkspaceRecord = {
                id: workspaceIdOf(name, new Set(current.map((it) => it.id))),
                name,
                path: real,
                kind: facts.repository ? "git" : "folder",
                addedAt,
                worktrees: DEFAULT_WORKTREE_POLICY,
                owned: [],
              }
              return Effect.succeed([made, [...current, made]] as const)
            })
            yield* refresh
            return yield* get(record.id)
          }),
      )

      const update = Effect.fn("workspaces.Workspaces.update")(
        (id: string, patch: WorkspacePatch) =>
          Effect.gen(function* () {
            const name = patch.name?.trim()
            const issue = name === undefined ? null : nameIssue(name)
            if (issue !== null) return yield* refused(issue, "name")
            if (patch.worktrees !== undefined) {
              const issues = policyIssues(patch.worktrees)
              if (issues.length > 0) {
                return yield* new Refused({
                  message: WorkspacesMessages.text("policyRefused"),
                  issues: issues.map((it) => ({ ...it, at: `worktrees.${it.at ?? ""}` })),
                })
              }
              const record = yield* records.get(id)
              const root = path.dirname(
                worktreePathFor(
                  {
                    ...(yield* workspaceOf(record)),
                    worktrees: { ...patch.worktrees, root: patch.worktrees.root.trim() },
                  },
                  "x",
                ),
              )
              yield* confinement
                .check(root)
                .pipe(Effect.mapError((error) => refused(error.message, "worktrees.root")))
            }
            if (patch.recipe !== undefined) {
              const issues = recipeIssues(patch.recipe)
              if (issues.length > 0) {
                return yield* new Refused({
                  message: WorkspacesMessages.text("recipeRefused"),
                  issues: issues.map((it) => ({ ...it, at: `recipe.${it.at ?? ""}` })),
                })
              }
            }
            if (patch.radar !== undefined) {
              const issues = radarIssues(patch.radar)
              if (issues.length > 0) {
                return yield* new Refused({
                  message: WorkspacesMessages.text("radarRefused"),
                  issues: issues.map((it) => ({ ...it, at: `radar.${it.at ?? ""}` })),
                })
              }
            }
            const recipe = patch.recipe
            const radar = patch.radar
            yield* records.change((current) =>
              current.some((it) => it.id === id)
                ? Effect.succeed([
                    undefined,
                    current.map((it) =>
                      it.id === id
                        ? {
                            ...it,
                            ...(name === undefined ? {} : { name }),
                            ...(patch.worktrees === undefined
                              ? {}
                              : {
                                  worktrees: {
                                    root: patch.worktrees.root.trim(),
                                    branch: patch.worktrees.branch.trim(),
                                  },
                                }),
                            ...(recipe === undefined ? {} : { recipe }),
                            ...(radar === undefined
                              ? {}
                              : {
                                  radar: {
                                    watch: radar.watch,
                                    ignore: radar.ignore
                                      .map((pattern) => pattern.trim())
                                      .filter((pattern) => pattern !== ""),
                                  },
                                }),
                          }
                        : it,
                    ),
                  ] as const)
                : Effect.fail(refused(WorkspacesMessages.text("unknown", { id }))),
            )
            yield* refresh
            return yield* get(id)
          }),
      )

      const remove = Effect.fn("workspaces.Workspaces.remove")((id: string) =>
        Effect.gen(function* () {
          yield* records.change((current) =>
            current.some((it) => it.id === id)
              ? Effect.succeed([undefined, current.filter((it) => it.id !== id)] as const)
              : Effect.fail(refused(WorkspacesMessages.text("unknown", { id }))),
          )
          yield* refresh
        }),
      )

      const place = (id: string, checkout: Checkout, run: string | null) =>
        Effect.gen(function* () {
          const workspace = yield* fresh(id)
          if (!workspace.available) {
            return yield* refused(
              WorkspacesMessages.text("unavailable", {
                name: workspace.name,
                path: workspace.path,
              }),
            )
          }
          const placed = (folder: string): PlacedCheckout => ({
            workspace: id,
            checkout,
            path: folder,
          })
          if (checkout._tag === "Main") return placed(workspace.path)
          if (workspace.kind !== "git") {
            return yield* refused(WorkspacesMessages.text("notGit", { name: workspace.name }))
          }
          switch (checkout._tag) {
            case "Existing": {
              const listed = yield* reads.worktrees(workspace.path)
              const real = yield* fs
                .realPath(checkout.path)
                .pipe(Effect.orElseSucceed(() => checkout.path))
              const entry =
                listed.find((it) => it.branch === checkout.branch && it.path === real) ??
                listed.find((it) => it.branch === checkout.branch)
              if (entry === undefined || entry === listed[0]) {
                return yield* refused(
                  WorkspacesMessages.text("worktreeMissing", { branch: checkout.branch }),
                )
              }
              if (entry.prunable) {
                return yield* refused(
                  WorkspacesMessages.text("worktreeGone", { branch: checkout.branch }),
                )
              }
              yield* confinement.check(entry.path)
              return placed(entry.path)
            }
            case "Isolated": {
              const made = yield* worktrees.create(id, {
                name: checkout.name,
                branch: checkout.branch,
                base: checkout.base,
              })
              return placed(made.path)
            }
            case "Branch": {
              const made = yield* worktrees.checkoutBranch(id, checkout.branch, run)
              return placed(made.path)
            }
          }
        })

      const gitOf = Effect.fn("workspaces.Workspaces.git")(function* (id: string) {
        const workspace = yield* fresh(id)
        const readAt = yield* Clock.currentTimeMillis
        const empty: WorkspaceGit = {
          workspace: id,
          status: null,
          worktrees: [],
          readAt,
          failure: null,
        }
        if (!workspace.available) {
          return {
            ...empty,
            failure: WorkspacesMessages.text("unavailable", {
              name: workspace.name,
              path: workspace.path,
            }),
          }
        }
        if (workspace.kind !== "git") return empty
        const status = yield* reads.status(workspace.path).pipe(
          Effect.map((value) => ({ value, failure: null })),
          Effect.catch((error) => Effect.succeed({ value: null, failure: error.message })),
        )
        const listed = yield* worktrees.list(id).pipe(
          Effect.map((value) => ({ value, failure: null })),
          Effect.catch((error) => Effect.succeed({ value: [], failure: error.message })),
        )
        return {
          ...empty,
          status: status.value,
          worktrees: listed.value,
          failure: status.failure ?? listed.failure,
        }
      })

      const diff = Effect.fn("workspaces.Workspaces.diff")((id: string, branch: string | null) =>
        Effect.gen(function* () {
          const workspace = yield* fresh(id)
          if (!workspace.available) {
            return yield* refused(
              WorkspacesMessages.text("unavailable", {
                name: workspace.name,
                path: workspace.path,
              }),
            )
          }
          if (workspace.kind !== "git") {
            return yield* refused(WorkspacesMessages.text("notGit", { name: workspace.name }))
          }
          if (branch === null) return yield* reads.diff(workspace.path, {})
          const listed = yield* reads.worktrees(workspace.path)
          const entry = listed.find((it, index) => index > 0 && it.branch === branch)
          if (entry === undefined) {
            return yield* refused(WorkspacesMessages.text("worktreeMissing", { branch }))
          }
          if (entry.prunable) {
            return yield* refused(WorkspacesMessages.text("worktreeGone", { branch }))
          }
          return yield* reads.diff(entry.path, {})
        }),
      )

      return Workspaces.of({
        diff,
        list: SubscriptionRef.get(live),
        recheck: refresh,
        changes: SubscriptionRef.changes(live),
        get,
        add,
        update,
        remove,
        byRemote: Effect.fn("workspaces.Workspaces.byRemote")((remotePath) =>
          Effect.map(SubscriptionRef.get(live), (all) =>
            all.filter(
              (workspace) =>
                workspace.remote !== null &&
                remotePathOf(workspace.remote)?.path.toLowerCase() === remotePath.toLowerCase(),
            ),
          ),
        ),
        place: Effect.fn("workspaces.Workspaces.place")((id, checkout, context) =>
          Effect.tap(place(id, checkout, context.run), (placed) =>
            Effect.andThen(
              placed.checkout._tag === "Main"
                ? Effect.void
                : preparation.prepare(id, placed.path, context),
              records.touch,
            ),
          ),
        ),
        git: gitOf,
        watchGit: (id) =>
          Stream.merge(
            Stream.fromEffectSchedule(Effect.void, Schedule.spaced(GIT_POLL)),
            Stream.map(records.touched, () => undefined),
          ).pipe(
            Stream.mapEffect(() => gitOf(id)),
            Stream.changesWith((a, b) => same({ ...a, readAt: 0 }, { ...b, readAt: 0 })),
          ),
      })
    }),
  )
}
