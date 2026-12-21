import {
  modeAtMost,
  type PermissionMode,
  Refused,
  type Run,
  type Session,
  SessionOrigin,
  SessionSpec,
  SessionsMessages,
  sessionSummaryOf,
} from "@daive/sdk/contracts"
import type * as Sdk from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import { grantOf, RunBody } from "../runs/index.ts"
import type { HeldSessions } from "../sessions/index.ts"

/** A session nobody holds, or another's: the same refusal, word for word. */
const unknownSession = (id: string) =>
  new Refused({ message: SessionsMessages.text("unknown", { id }) })

/**
 * The session `id` as its holder sees it, each call checked again by `check` (still held, still
 * its own) before it reaches the core's service. What it sends waits for a place as a plugin's
 * message, unless the body of a live run sends it (`RunBody`). Never `answer`, never a mode:
 * `setOptions` drops one a caller would slip in. `close("keep")` stops holding it at once;
 * `close("remove")` takes its worktree too, refused while it works.
 */
export const ownSessionOf = (
  held: HeldSessions["Service"],
  id: string,
  check: Effect.Effect<Session, Refused>,
): Sdk.OwnSession => ({
  id,
  summary: Effect.map(check, sessionSummaryOf),
  // The body of a live run sends without waiting for a place: the run already has its own. A
  // plugin outside of any run waits behind my messages. A label puts it in its envelope, which the
  // conversation draws as the plugin's line and reads again after a restart: the core puts it on
  // (`SendOptions.label`), and for this send alone.
  send: (text, options) =>
    Effect.andThen(
      check,
      Effect.flatMap(RunBody, (body) =>
        held.send(id, text, {
          by: "plugin",
          ...(body === null ? {} : { now: true }),
          ...(options?.label === undefined ? {} : { label: options.label }),
        }),
      ),
    ),
  watch: Stream.unwrap(Effect.as(check, held.watch(id))),
  drafts: Stream.unwrap(Effect.as(check, held.drafts(id))),
  interrupt: Effect.andThen(check, held.interrupt(id)),
  setOptions: (options) =>
    Effect.andThen(
      check,
      held.setOptions(id, {
        ...(options.model === undefined ? {} : { model: options.model }),
        ...(options.effort === undefined ? {} : { effort: options.effort }),
      }),
    ).pipe(Effect.asVoid),
  result: Effect.andThen(check, held.result(id)),
  relocate: (cwd, origin) =>
    Effect.andThen(check, held.relocate(id, cwd, origin)).pipe(Effect.asVoid),
  close: (worktree) =>
    Effect.andThen(check, worktree === "keep" ? held.remove(id) : held.close(id, "remove")),
})

/** What the facade of a plugin reads to tell its sessions from the others. */
export interface PluginSessionsDeps {
  readonly held: HeldSessions["Service"]
  /** The run `id`, while it is kept; `undefined` once it is gone (purged, or never). */
  readonly runOf: (id: string) => Effect.Effect<Run | undefined>
  /** The plugin that declares the action kind `kind` in its manifest, now. */
  readonly ownerOfKind: (kind: string) => Effect.Effect<string | undefined>
  /** My default permission mode, now. */
  readonly mine: Effect.Effect<PermissionMode>
}

/**
 * The SDK's `Sessions` of the plugin `id`, written key by key and never spread from the core's
 * service: every session as a row shows it (`SessionSummary`), and whole only those it holds.
 * A session is its own when it opened it (`origin.plugin`, which the core forces on `create`), or
 * when a run of an action kind it declares opened it (the run's subject, while the run is kept):
 * the core opens a run's sessions under its own origin, so that an agent's or a script's sessions
 * would be lost to them otherwise. Ownership is judged by the plugin's id, never by a version
 * loaded: a reload keeps every one.
 */
export const pluginSessionsOf = (id: string, deps: PluginSessionsDeps): Sdk.Sessions["Service"] => {
  const { held } = deps

  const isOwn = (session: Session): Effect.Effect<boolean> =>
    Effect.gen(function* () {
      if (session.origin?.plugin === id) return true
      if (session.run === null) return false
      const run = yield* deps.runOf(session.run)
      if (run === undefined) return false
      return (yield* deps.ownerOfKind(run.subject.kind)) === id
    })

  /** The session `session`, still held and still its own; refused as unknown otherwise. */
  const ownedNow = (session: string): Effect.Effect<Session, Refused> =>
    held.get(session).pipe(
      Effect.mapError(() => unknownSession(session)),
      Effect.flatMap((found) =>
        Effect.flatMap(isOwn(found), (own) =>
          own ? Effect.succeed(found) : Effect.fail(unknownSession(session)),
        ),
      ),
    )

  const ownOf = (session: string) => ownSessionOf(held, session, ownedNow(session))

  return {
    list: Effect.map(held.list, (all) => all.map(sessionSummaryOf)),
    changes: Stream.map(held.changes, (all) => all.map(sessionSummaryOf)),
    // A session a plugin opens is its own: `origin.plugin` is its id, whatever it says. The run,
    // the action, the placement, the silence, the grant, the subagents and what it listens to are the core's to set,
    // never a plugin's. Opened from a run's body, it gets the run's bounds, as one the body opens through
    // `openSession`: a body cannot open one in a mode, or a trust, the run may not have. Outside of
    // any run, something I set up acts without my gesture (`behind: "rule"`): the wider of my mode
    // and `acceptEdits` at most, so that `auto` is a plugin's only when it is mine.
    create: Effect.fn("app.Sessions.create")(function* (given: Sdk.PluginSessionSpec) {
      const {
        run: _run,
        action: _action,
        silent: _silent,
        workspace: _workspace,
        worktree: _worktree,
        grant: _grant,
        subagents: _subagents,
        listens: _listens,
        ...spec
      } = given as SessionSpec
      const body = yield* RunBody
      const bounds =
        body === null
          ? yield* Effect.map(deps.mine, (mine) => {
              const grant = grantOf({ _tag: "PluginSession", mine })
              return {
                permissionMode: modeAtMost(spec.permissionMode ?? mine, grant.maxMode),
                grant,
                readOutside: false,
              }
            })
          : yield* body.bounds(spec.permissionMode)
      const session = yield* held.create(
        new SessionSpec({
          ...spec,
          ...(bounds.permissionMode === undefined ? {} : { permissionMode: bounds.permissionMode }),
          grant: bounds.grant,
          ...(bounds.readOutside ? { readOutside: true } : {}),
          origin: new SessionOrigin({ ...(spec.origin ?? { kind: "session" }), plugin: id }),
        }),
      )
      return ownOf(session.id)
    }),
    own: Effect.fn("app.Sessions.own")(function* (session: string) {
      yield* ownedNow(session)
      return ownOf(session)
    }),
  }
}
