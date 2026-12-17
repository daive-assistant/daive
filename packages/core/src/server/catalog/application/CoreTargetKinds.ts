import {
  type FieldInfo,
  TargetMissing,
  TargetsMessages,
  TargetUnreachable,
  WORKSPACE_FIELDS,
  WORKSPACE_KIND,
  WORKTREE_FIELDS,
  WORKTREE_KIND,
  type Workspace,
  WorkspacesMessages,
  type Worktree,
  worktreeId,
} from "@daive/sdk/contracts"
import { type TargetField, type TargetKind, targetKind } from "@daive/sdk/server"
import { Effect, Layer, Schedule, Stream } from "effect"
import { Workspaces, Worktrees } from "../../workspaces/index.ts"
import { CORE_OWNER } from "../domain/registryChecks.ts"
import { Catalog } from "./Catalog.ts"

/** How often the worktrees of every workspace are read again for the catalog. */
export const WORKTREES_POLL = "15 seconds"

/** A worktree as a target: with the workspace it belongs to (its default branch). */
export interface WorktreeTarget {
  readonly worktree: Worktree
  readonly workspace: Workspace
}

/** The record of `fields`, as a kind declares them; values come from `values`. */
const fieldsOf = <E>(fields: ReadonlyArray<FieldInfo>): Record<string, TargetField<E>> =>
  Object.fromEntries(
    fields.map((field) => [
      field.name,
      {
        type: field.type,
        label: field.label,
        description: field.description,
        trust: field.trust,
      },
    ]),
  )

/** The page of the worktree on `branch` (the route takes the branch, slashes and all). */
export const worktreeHref = (workspace: string, branch: string) =>
  `/workspaces/${encodeURIComponent(workspace)}/worktrees/${branch
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`

/** `<workspace>:<branch>`, read back. */
const splitWorktreeId = (id: string) => {
  const at = id.indexOf(":")
  return at <= 0 ? null : { workspace: id.slice(0, at), branch: id.slice(at + 1) }
}

/** Only worktrees with a branch, whose folder is there, are targets. */
const isTarget = (worktree: Worktree): worktree is Worktree & { readonly branch: string } =>
  worktree.branch !== null && !worktree.prunable

/**
 * The core's own kinds of target, registered through the same `Catalog` as the plugins', owner
 * `core`, and published: `workspace` (every workspace) and `worktree` (the worktrees of every
 * available repository, read again every 15 s). Neither is a row of a store.
 */
export const CoreTargetKinds = Layer.effectDiscard(
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const workspaces = yield* Workspaces
    const worktrees = yield* Worktrees

    const workspaceKind: TargetKind<Workspace> = targetKind({
      kind: WORKSPACE_KIND,
      label: TargetsMessages.text("kind.workspace"),
      plural: TargetsMessages.text("kind.workspaces"),
      trust: "own",
      fields: fieldsOf(WORKSPACE_FIELDS),
      identify: (workspace) => ({
        id: workspace.id,
        label: workspace.name,
        title: workspace.name,
        url: null,
        href: `/workspaces/${encodeURIComponent(workspace.id)}`,
        name: workspace.id,
      }),
      values: (workspace) => ({
        id: workspace.id,
        path: workspace.path,
        remote: workspace.remote,
        default_branch: workspace.defaultBranch,
        kind: workspace.kind,
      }),
      resolve: (id) =>
        workspaces
          .get(id)
          .pipe(
            Effect.mapError(
              (refused) =>
                new TargetMissing({ ref: { kind: WORKSPACE_KIND, id }, message: refused.message }),
            ),
          ),
      workspaceFor: (workspace) => ({ _tag: "Found", workspace: workspace.id }),
    })

    const worktreeKind: TargetKind<WorktreeTarget> = targetKind({
      kind: WORKTREE_KIND,
      label: TargetsMessages.text("kind.worktree"),
      plural: TargetsMessages.text("kind.worktrees"),
      trust: "own",
      fields: fieldsOf(WORKTREE_FIELDS),
      identify: ({ worktree, workspace }) => {
        const branch = worktree.branch ?? ""
        return {
          id: worktreeId(worktree.workspace, branch),
          // What a person reads ("api · fix-login-redirect"), not the key of the id.
          label: `${workspace.name} · ${branch}`,
          title: branch,
          url: null,
          href: worktreeHref(worktree.workspace, branch),
          name: branch,
        }
      },
      values: ({ worktree, workspace }) => ({
        workspace: worktree.workspace,
        path: worktree.path,
        default_branch: workspace.defaultBranch,
        ahead: worktree.ahead,
        behind: worktree.behind,
        dirty: worktree.dirty,
        owned: worktree.owned,
      }),
      branchOf: ({ worktree }) => worktree.branch,
      resolve: (id) =>
        Effect.gen(function* () {
          const ref = { kind: WORKTREE_KIND, id }
          const parts = splitWorktreeId(id)
          const missing = new TargetMissing({
            ref,
            message: WorkspacesMessages.text("worktreeMissing", { branch: parts?.branch ?? id }),
          })
          if (parts === null) return yield* missing
          const workspace = yield* workspaces
            .get(parts.workspace)
            .pipe(
              Effect.mapError((refused) => new TargetMissing({ ref, message: refused.message })),
            )
          const listed = yield* worktrees
            .list(parts.workspace)
            .pipe(Effect.mapError((refused) => new TargetUnreachable({ message: refused.message })))
          const worktree = listed.find((it) => isTarget(it) && it.branch === parts.branch)
          return worktree === undefined ? yield* missing : { worktree, workspace }
        }),
      workspaceFor: ({ worktree }) => ({
        _tag: "Found",
        workspace: worktree.workspace,
        checkout: { _tag: "Existing", branch: worktree.branch ?? "", path: worktree.path },
      }),
    })

    /** The worktrees of every available repository; one that cannot be read gives none. */
    const allWorktrees = Effect.gen(function* () {
      const repositories = (yield* workspaces.list).filter(
        (workspace) => workspace.kind === "git" && workspace.available,
      )
      const lists = yield* Effect.forEach(
        repositories,
        (workspace) =>
          worktrees.list(workspace.id).pipe(
            Effect.map((listed) =>
              listed.filter(isTarget).map((worktree) => ({ worktree, workspace })),
            ),
            Effect.orElseSucceed(() => []),
          ),
        { concurrency: 2 },
      )
      return lists.flat()
    })

    yield* catalog.registerTargetKind(CORE_OWNER, workspaceKind)
    yield* catalog.registerTargetKind(CORE_OWNER, worktreeKind)
    yield* catalog.publish(CORE_OWNER, WORKSPACE_KIND, workspaces.changes)
    yield* catalog.publish(
      CORE_OWNER,
      WORKTREE_KIND,
      Stream.merge(
        Stream.map(workspaces.changes, () => undefined),
        Stream.fromEffectSchedule(Effect.void, Schedule.spaced(WORKTREES_POLL)),
      ).pipe(
        Stream.mapEffect(() => allWorktrees),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      ),
    )
  }),
)
