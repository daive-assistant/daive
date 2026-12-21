import {
  type LabelledRef,
  type LaunchRequest,
  launchableIn,
  offerSightOf,
  parseSubjectKey,
  Refused,
  type ResolvedInput,
  roleOf,
  type Session,
  type SessionListen,
  type SessionSpec,
  SessionsMessages,
  SUBAGENT_LIMITS,
  type Subject,
  subagentKeyOf,
  WORKSPACE_KIND,
  WORKTREE_KIND,
  worktreeId,
} from "@daive/sdk/contracts"
import type { ActionKind, SubagentSide } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"
import { Catalog, Planner } from "../catalog/index.ts"
import { Runs } from "../runs/index.ts"
import {
  type OfferedSubagent,
  placementWants,
  SessionSubagents,
  SUBAGENT_TEXTS,
  type SubagentChoice,
  subagentChoicesOf,
} from "../sessions/index.ts"
import { Workspaces } from "../workspaces/index.ts"

/** How long the inputs of a subagent may take to read on its target. */
const BRIEF_READ = "10 seconds"

/** One offered subagent, with what the core keeps to brief it. */
interface Held {
  readonly offered: OfferedSubagent
  readonly choice: SubagentChoice
  readonly side: SubagentSide
}

/**
 * The sessions' port to my actions as subagents (`SessionSubagents`), wired on the catalog, the
 * planner, the runs and the workspaces, which the sessions do not know. A session is offered the
 * actions of a kind that works as a subagent (`ActionKind.subagent`) whose binding takes what it
 * works on: its run's targets, else its worktree and its workspace. Never its own action, never for
 * a session that has none (`SessionSpec.subagents`), that nobody is behind, or of a dry run.
 */
export const SessionSubagentsLive = Layer.effect(
  SessionSubagents,
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const planner = yield* Planner
    const runs = yield* Runs
    const workspaces = yield* Workspaces

    /** What `session` works on, in order: its run's targets, else its worktree and its workspace. */
    const targetsOf = (session: Session) =>
      Effect.gen(function* () {
        if (session.run !== null) {
          const run = yield* runs.get(session.run).pipe(Effect.option)
          const targets = Option.isSome(run) ? Object.values(run.value.targets).flat() : []
          if (targets.length > 0) return targets
        }
        if (session.workspace === null) return []
        const workspace = yield* workspaces.get(session.workspace).pipe(Effect.option)
        const name = Option.isSome(workspace) ? workspace.value.name : session.workspace
        const own: LabelledRef = { kind: WORKSPACE_KIND, id: session.workspace, label: name }
        const branch = session.worktree?.branch
        return branch === undefined
          ? [own]
          : [
              {
                kind: WORKTREE_KIND,
                id: worktreeId(session.workspace, branch),
                label: `${name} · ${branch}`,
              },
              own,
            ]
      })

    /** The branch the session's folder is on now: its worktree's, else its workspace's. */
    const branchOf = (session: Session) =>
      session.worktree !== null
        ? Effect.succeed<string | null>(session.worktree.branch)
        : session.workspace === null
          ? Effect.succeed<string | null>(null)
          : workspaces.git(session.workspace).pipe(
              Effect.map((git) => git.status?.branch ?? null),
              Effect.orElseSucceed(() => null),
            )

    /** The branch of `target`, as its kind publishes it, without reading its source. */
    const targetBranchOf = (target: LabelledRef) =>
      Effect.map(
        catalog.publishedOf(target.kind),
        (all) =>
          all.find((one) => one.ref.kind === target.kind && one.ref.id === target.id)?.branch ??
          null,
      )

    const heldOf = (session: Session, spec: SessionSpec) =>
      Effect.gen(function* () {
        // None for a session that asked for none, nobody is behind, or of a dry run (`shadow`).
        if (spec.subagents !== true || session.grant.behind === "nobody" || session.grant.shadow) {
          return []
        }
        const snapshot = yield* Stream.runHead(catalog.snapshot)
        if (Option.isNone(snapshot)) return []
        const kinds = new Map<string, ActionKind>()
        for (const info of snapshot.value.actionKinds) {
          // `kindOf` reads the kind of a subject alone.
          const kind = yield* catalog
            .kindOf({ kind: info.kind, name: "" })
            .pipe(Effect.orElseSucceed(() => null))
          if (kind?.subagent !== undefined) kinds.set(info.kind, kind)
        }
        if (kinds.size === 0) return []
        const own = spec.action === undefined ? null : parseSubjectKey(spec.action)
        const choices = subagentChoicesOf(
          snapshot.value.launchables,
          (kind) => kinds.has(kind),
          yield* targetsOf(session),
          own,
        )
        const held: Array<Held> = []
        const taken = new Set<string>()
        let branch: string | null | undefined
        for (const choice of choices) {
          if (held.length >= SUBAGENT_LIMITS.offered) break
          const found = yield* catalog.definitionOf(choice.launchable.subject)
          const side = found?.kind.subagent
          if (found === null || side === undefined) continue
          // A plugin's code: what dies in it offers nothing, and the session goes on.
          const look = yield* side
            .look(found.def)
            .pipe(Effect.catchDefect(() => Effect.succeed(null)))
          if (look === null) continue
          const key = subagentKeyOf(choice.launchable.subject, taken)
          taken.add(key)
          if (branch === undefined) branch = yield* branchOf(session)
          const wants = placementWants(choice.binding.placement ?? choice.launchable.placement)
          held.push({
            choice,
            side,
            offered: {
              key,
              subject: choice.launchable.subject,
              label: choice.launchable.label,
              description: choice.launchable.description,
              target: choice.target,
              where: {
                folder: session.cwd,
                branch,
                wants: wants.target ? yield* targetBranchOf(choice.target) : null,
                apart: wants.apart,
              },
              shadowed: false,
              look: { ...look, description: `${look.description}${SUBAGENT_TEXTS.mark}` },
            },
          })
        }
        return held
      })

    const gone = (key: string) =>
      new Refused({ message: SessionsMessages.text("subagentGone", { key }) })

    return SessionSubagents.of({
      offered: Effect.fn("app.SessionSubagents.offered")(function* (session, spec) {
        return (yield* heldOf(session, spec)).map((one) => one.offered)
      }),

      brief: Effect.fn("app.SessionSubagents.brief")(function* (session, spec, key) {
        const held = (yield* heldOf(session, spec)).find((one) => one.offered.key === key)
        if (held === undefined) return yield* gone(key)
        const found = yield* catalog.definitionOf(held.choice.launchable.subject)
        if (found === null) return yield* gone(key)
        const { choice } = held
        const request: LaunchRequest = {
          subject: choice.launchable.subject,
          targets: {
            [roleOf(choice.binding)]: [{ kind: choice.target.kind, id: choice.target.id }],
          },
          inputs: {},
          workspace: session.workspace,
          seen: "",
        }
        const prepared = yield* planner.prepare(request).pipe(
          Effect.timeoutOption(BRIEF_READ),
          Effect.flatMap((it) =>
            Option.isSome(it)
              ? Effect.succeed(it.value)
              : Effect.fail(
                  new Refused({ message: SessionsMessages.text("subagentUnread", { key }) }),
                ),
          ),
        )
        // What it could not read stays out: its placeholder renders as nothing, as in a run.
        const inputs = prepared.plan.inputs.flatMap(
          ({ name, value, source, trust, state }): ReadonlyArray<ResolvedInput> =>
            state === "ready" || state === "empty" ? [{ name, value, source, trust }] : [],
        )
        const text = yield* held.side
          .brief(found.def, inputs)
          .pipe(Effect.mapError((failed) => new Refused({ message: failed.message })))
        return {
          text: text.slice(0, SUBAGENT_LIMITS.brief),
          outside: inputs.some((input) => input.trust === "outside"),
        }
      }),

      sightOf: Effect.fn("app.SessionSubagents.sightOf")(function* (
        listener: Subject,
        listen: SessionListen,
      ) {
        if (listen.offer === null) return null
        const snapshot = yield* Stream.runHead(catalog.snapshot)
        if (Option.isNone(snapshot)) return null
        return offerSightOf(listener, listen, launchableIn(snapshot.value, listen.offer))
      }),
    })
  }),
)
