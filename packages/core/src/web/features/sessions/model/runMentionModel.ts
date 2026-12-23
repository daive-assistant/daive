import {
  bindingFor,
  type LabelledRef,
  type Launchable,
  needsNoTarget,
  type RunSummary,
  type Session,
  type Subject,
  subjectKey,
  type TargetSummary,
  WORKSPACE_KIND,
  WORKTREE_KIND,
  worktreeId,
} from "@daive/sdk/contracts"

/**
 * `@run-` in a session's composer, the pure part: which actions it offers, in which order, on
 * what, and what the card I launch from opens with.
 */

/** What follows `@` to reach my actions: `@run-ready`. */
export const RUN_PREFIX = "run-"

/** The core's `session` kind: never what makes the list "empty". */
const SESSION_KIND = "session"

/** One action the `@run-` list offers, and the target of the session it would take. */
export interface RunChoice {
  readonly launchable: Launchable
  /** The first of what the session works on that it takes; `null` when it takes none. */
  readonly on: LabelledRef | null
}

/**
 * What a session works on, labelled, the most precise first: its run's targets (as read, a guessed
 * link left out by the caller), then its worktree, then its workspace (named by `workspaceName`),
 * each once.
 */
export const sessionTargetsOf = (
  session: Pick<Session, "workspace" | "worktree">,
  runTargets: ReadonlyArray<TargetSummary>,
  workspaceName: (id: string) => string,
): ReadonlyArray<LabelledRef> => {
  const own: ReadonlyArray<LabelledRef> =
    session.workspace === null
      ? []
      : [
          ...(session.worktree === null
            ? []
            : [
                {
                  kind: WORKTREE_KIND,
                  id: worktreeId(session.workspace, session.worktree.branch),
                  label: session.worktree.branch,
                },
              ]),
          { kind: WORKSPACE_KIND, id: session.workspace, label: workspaceName(session.workspace) },
        ]
  const seen = new Set<string>()
  return [
    ...runTargets.map((one) => ({ kind: one.ref.kind, id: one.ref.id, label: one.label })),
    ...own,
  ].filter((ref) => {
    const key = JSON.stringify([ref.kind, ref.id])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Whether `choice` starts from the session as it is: on what it works on, or on nothing. */
const startsHere = ({ launchable, on }: RunChoice): boolean =>
  on !== null || needsNoTarget(launchable)

/** How many of `runs` each action launched, by `subjectKey`: what "the most used" counts. */
export const usesOf = (
  runs: ReadonlyArray<Pick<RunSummary, "subject">>,
): ReadonlyMap<string, number> => {
  const uses = new Map<string, number>()
  for (const run of runs) {
    const key = subjectKey(run.subject)
    uses.set(key, (uses.get(key) ?? 0) + 1)
  }
  return uses
}

/**
 * The actions `@run-` offers, best first: those that take something the session works on, or need
 * no target, first, then the most used, then the catalog's order; what I type ranks them again, in this order within
 * a rank. `launchables` holds only listed actions: an unlisted one (a script's test) is never
 * offered.
 */
export const runChoicesOf = (
  launchables: ReadonlyArray<Launchable>,
  targets: ReadonlyArray<LabelledRef>,
  uses: ReadonlyMap<string, number>,
): ReadonlyArray<RunChoice> =>
  launchables
    .map((launchable, index) => ({
      launchable,
      on: targets.find((target) => bindingFor(launchable, target.kind) !== undefined) ?? null,
      uses: uses.get(subjectKey(launchable.subject)) ?? 0,
      index,
    }))
    .toSorted(
      (a, b) =>
        Number(startsHere(b)) - Number(startsHere(a)) || b.uses - a.uses || a.index - b.index,
    )
    .map(({ launchable, on }) => ({ launchable, on }))

/** Whether I have no action of my own yet: only the core's `session` kind, if anything. */
export const noActionYet = (launchables: ReadonlyArray<Pick<Launchable, "subject">>): boolean =>
  launchables.every((one) => one.subject.kind === SESSION_KIND)

/** The key of a `@run-` row that leads to where I write a new action of `kind`. */
export const createKey = (kind: string): string => `create:${kind}`

/** Whether a `@run-` row is one that leads to where I write a new action. */
export const isCreateKey = (key: string): boolean => key.startsWith("create:")

/** What I launch from the composer, as the card above it opens. */
export interface MyLaunch {
  readonly subject: Subject
  /** The target it takes from the session, none when it takes none. */
  readonly targets: ReadonlyArray<LabelledRef>
  /** Bumped by each choice: the card opens again, as new, on the same action. */
  readonly stamp: number
  /** The runs it launched, once it did. */
  readonly launched: ReadonlyArray<string> | null
}
