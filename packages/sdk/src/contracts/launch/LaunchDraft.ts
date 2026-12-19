import { Schema } from "effect"
import { type Launchable, roleOf, Subject } from "../actions/Action.ts"
import type { Session } from "../sessions/Session.ts"
import { fingerprint } from "../values/fingerprint.ts"
import { Text } from "../values/Text.ts"
import { LabelledRef, Value } from "../values/Value.ts"
import type { Checkout } from "../workspaces/Placement.ts"
import { PlannedPlacement } from "../workspaces/Placement.ts"
import type { WorkspaceId } from "../workspaces/Workspace.ts"
import { LaunchRequest } from "./Launch.ts"
import { bindingFor } from "./plan.ts"

/** The targets one launch from a session takes at most: one run each. */
export const LAUNCH_TARGETS_AT_MOST = 12
/** The characters of Claude's words a card keeps. */
export const LAUNCH_WHY_AT_MOST = 300
/**
 * A launch card is put aside after this long at most, so that the call that asked it ends in time
 * (`Preferences.sessions.parkAfterMinutes` when it is shorter).
 */
export const LAUNCH_PARK_MS = 8 * 60_000

/** A launch Claude wrote and I have not answered: in the request of its session. */
export const LaunchDraft = Schema.Struct({
  subject: Subject,
  /** As the action was named, should it disappear before I answer. */
  label: Text,
  /** Claude's words, never Daive's. */
  why: Schema.String.check(Schema.isMaxLength(LAUNCH_WHY_AT_MOST)),
  /** What Claude asked, as it asked it: what `changesOf` compares to. */
  asked: Schema.Struct({
    inputs: Schema.Record(Schema.String, Value),
    targets: Schema.Array(LabelledRef).check(Schema.isMaxLength(LAUNCH_TARGETS_AT_MOST)),
  }),
  /** As the server planned it when Claude called: one per run, each request with its `seen`. */
  planned: Schema.Array(Schema.Struct({ request: LaunchRequest, placement: PlannedPlacement })),
  /** The session read text written by others: every input goes `outside`. */
  outside: Schema.Boolean,
  /**
   * Its kind said the action is not as I approved it when Claude called (`ActionKind.unapproved`,
   * a script whose folder changed): my yes runs it without approving it, and each write asks me.
   */
  unapproved: Schema.optionalKey(Schema.Boolean),
})
export type LaunchDraft = typeof LaunchDraft.Type

/** One thing I changed in a draft, as Claude reads it. */
export interface DraftChange {
  readonly what: string
  readonly from: Value
  readonly to: Value
}

/** The targets of `requests`, as `kind:id`, in order. */
const refsOf = (requests: ReadonlyArray<LaunchRequest>): ReadonlyArray<string> =>
  requests.flatMap((request) =>
    Object.values(request.targets)
      .flat()
      .map((ref) => `${ref.kind}:${ref.id}`),
  )

/** What `changesOf` may know besides the draft. */
export interface DraftKnown {
  /** The label of a target by `kind:id`, for one Claude did not name. */
  readonly labels?: ReadonlyMap<string, string>
  /** The workspace the draft had when it planned nothing (the session's): not a change of mine. */
  readonly workspace?: string | null
}

/**
 * What I changed of `draft` in `requests`, as Claude reads it: each input whose value is not the
 * one Claude asked, the targets when they are not those it asked (by label when it named them, or
 * when `known.labels` has one I picked), and the workspace. Pure.
 */
export const changesOf = (
  draft: LaunchDraft,
  requests: ReadonlyArray<LaunchRequest>,
  known: DraftKnown = {},
): ReadonlyArray<DraftChange> => {
  const changes: Array<DraftChange> = []
  const inputs = requests[0]?.inputs ?? {}
  const names = [...new Set([...Object.keys(draft.asked.inputs), ...Object.keys(inputs)])].sort()
  for (const name of names) {
    const from = draft.asked.inputs[name] ?? null
    const to = inputs[name] ?? null
    if (fingerprint(from) !== fingerprint(to)) changes.push({ what: name, from, to })
  }
  const asked = draft.asked.targets.map((ref) => `${ref.kind}:${ref.id}`)
  const given = refsOf(requests)
  if (fingerprint(asked) !== fingerprint(given)) {
    const labelOf = (key: string) =>
      draft.asked.targets.find((ref) => `${ref.kind}:${ref.id}` === key)?.label ??
      known.labels?.get(key) ??
      key
    changes.push({
      what: "targets",
      from: draft.asked.targets.map((ref) => ref.label),
      to: given.map(labelOf),
    })
  }
  const was = draft.planned[0]?.request.workspace ?? known.workspace ?? null
  const now = requests[0]?.workspace ?? null
  if (now !== null && now !== was) changes.push({ what: "workspace", from: was, to: now })
  return changes
}

/**
 * The requests of a launch of `launchable` from `session` on `targets` with `inputs`: one per
 * target (a launch takes one), or one with no target. The workspace is the session's by default,
 * and `seen` is "": the server plans each and gives it its own. Pure.
 */
export const requestsOf = (
  launchable: Launchable,
  targets: ReadonlyArray<LabelledRef>,
  inputs: Readonly<Record<string, Value>>,
  session: Pick<Session, "id" | "workspace">,
): ReadonlyArray<LaunchRequest> => {
  const base = {
    subject: launchable.subject,
    inputs: { ...inputs },
    workspace: session.workspace,
    seen: "",
    session: session.id,
  }
  if (targets.length === 0) return [{ ...base, targets: {} }]
  return targets.map((target) => {
    const binding = bindingFor(launchable, target.kind)
    const role = binding === undefined ? target.kind : roleOf(binding)
    return { ...base, targets: { [role]: [{ kind: target.kind, id: target.id }] } }
  })
}

/**
 * The place of `session`, for `Here` (`PlanInput.here`): its worktree as `Existing`, else the main
 * folder of its workspace; `undefined` when it is in no workspace. Pure.
 */
export const hereOf = (
  session: Pick<Session, "workspace" | "worktree">,
): { readonly workspace: WorkspaceId; readonly checkout: Checkout } | undefined =>
  session.workspace === null
    ? undefined
    : {
        workspace: session.workspace,
        checkout:
          session.worktree === null
            ? { _tag: "Main" }
            : { _tag: "Existing", branch: session.worktree.branch, path: session.worktree.path },
      }
