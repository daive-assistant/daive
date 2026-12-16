import { PermissionRequest, type Session } from "@daive/sdk/contracts"
import type { SessionCall, SessionTool } from "@daive/sdk/server"
import { Effect, type Schema } from "effect"
import { SESSION_MODEL_TEXTS } from "../domain/ModelTexts.ts"
import type { AskOutcome } from "../ports/ClaudeCode.ts"

/**
 * Confirmation and outside text. A call to a tool Daive gave the
 * session goes through here, whatever the session's mode says:
 *
 * - a tool with `confirm` always asks the person first, with its preview;
 * - a tool with `secret` always asks too, its request naming the secret (`PermissionRequest.
 *   secret`): the person's card writes the value to the vault itself, then allows the call; the
 *   value never comes here. Declined, the call fails with why;
 * - a tool that `writes` is refused, before any preview, in a session of a run nobody launched
 *   (`Session.unattended`);
 * - a tool that `writes` asks too once the session read outside text (`Session.readOutside`);
 * - neither can be "always allowed": their request says it would allow nothing more;
 * - a tool of trust `outside` that returned marks the session, for good;
 * - before all this, a tool's own `refuse` may turn the call down (a write in a run nobody
 *   launched), so that no preview is ever asked for it.
 *
 * The rule is kept in the tool's handler rather than in Claude Code's permission callback, so that
 * no permission mode ("Auto" included) can let such a call through.
 */

// biome-ignore lint/suspicious/noExplicitAny: a tool of any parameters
type AnyTool = SessionTool<any>

/** What names the secret a call of `tool` asks the person for, if it asks for one. */
const secretOf = (tool: AnyTool) => tool.secret

/** Whether a call of `tool` in `session` waits for the person's yes, whatever the mode. */
export const mustConfirm = (
  tool: AnyTool,
  session: Pick<Session, "readOutside">,
  args?: unknown,
): boolean =>
  asksToConfirm(tool, args) ||
  secretOf(tool) !== undefined ||
  (tool.writes === true && session.readOutside)

/** Whether `tool`'s own confirmation asks for a call with `args` (every call without `when`). */
const asksToConfirm = (tool: AnyTool, args: unknown): boolean => {
  const confirm = tool.confirm
  if (confirm === undefined) return false
  if (confirm.when === undefined || args === undefined) return true
  return confirm.when(args as never)
}

/** Whether a call of `tool` in `session` is refused outright: a write nobody launched. */
export const refusedUnattended = (tool: AnyTool, session: Pick<Session, "unattended">): boolean =>
  tool.writes === true && session.unattended === true

/** Whether what `tool` returns marks the session `readOutside`. */
export const marksOutside = (tool: AnyTool): boolean => tool.trust === "outside"

/** What a confirmed call shows: its preview, and no grant (never "always allowed"). */
export const confirmRequestOf = (input: {
  readonly id: string
  readonly name: string
  readonly args: unknown
  readonly preview: PermissionRequest["preview"]
  readonly secret?: PermissionRequest["secret"]
}): PermissionRequest =>
  new PermissionRequest({
    id: input.id,
    tool: input.name,
    input: input.args,
    title: null,
    reason: null,
    preview: input.preview,
    grants: [],
    ...(input.secret === undefined ? {} : { secret: input.secret }),
  })

export interface GuardedCall {
  readonly tool: AnyTool
  /** The name the model calls it by, `mcp__daive__<name>`. */
  readonly name: string
  /** The arguments, decoded by the tool's `parameters`. */
  readonly args: Schema.Struct.Type<Schema.Struct.Fields>
  readonly call: SessionCall
  /** A fresh id for the request. */
  readonly requestId: string
  /** Asks the person, as Claude Code's own requests are asked. */
  readonly ask: (request: PermissionRequest) => Effect.Effect<AskOutcome>
  /** Marks the session `readOutside`. */
  readonly markOutside: Effect.Effect<void>
}

/** Runs a call of a tool of Daive with the rules above. What fails is what the model reads. */
export const guarded = (guard: GuardedCall): Effect.Effect<unknown, { readonly message: string }> =>
  Effect.gen(function* () {
    const { tool, call } = guard
    if (refusedUnattended(tool, call.session)) {
      return yield* Effect.fail({ message: SESSION_MODEL_TEXTS.unattendedWrite })
    }
    const refusal = tool.refuse === undefined ? null : yield* tool.refuse(call)
    if (refusal !== null) return yield* Effect.fail({ message: refusal })
    if (mustConfirm(tool, call.session, guard.args)) {
      const asksSecret = secretOf(tool)
      const secret =
        asksSecret === undefined
          ? undefined
          : yield* asksSecret(guard.args, call).pipe(
              Effect.map(({ owner, name }) => ({ owner, name })),
              Effect.mapError((error) => ({
                message: SESSION_MODEL_TEXTS.previewFailed(error.reason),
              })),
            )
      const preview =
        tool.confirm === undefined || !asksToConfirm(tool, guard.args)
          ? null
          : yield* tool.confirm.preview(guard.args, call).pipe(
              // `reason` is the plugin's English sentence for a model.
              Effect.mapError((error) => ({
                message: SESSION_MODEL_TEXTS.previewFailed(error.reason),
              })),
            )
      const outcome = yield* guard.ask(
        confirmRequestOf({
          id: guard.requestId,
          name: guard.name,
          args: guard.args,
          preview,
          ...(secret === undefined ? {} : { secret }),
        }),
      )
      switch (outcome._tag) {
        case "Parked":
          return yield* Effect.fail({ message: SESSION_MODEL_TEXTS.notConfirmed })
        case "Deny":
          return yield* Effect.fail({
            message:
              secret === undefined
                ? SESSION_MODEL_TEXTS.declined(outcome.reason)
                : SESSION_MODEL_TEXTS.secretDeclined,
          })
        default:
          break
      }
    }
    const result = yield* tool.handler(guard.args, { ...call, markOutside: guard.markOutside })
    if (marksOutside(tool)) yield* guard.markOutside
    return result
  })
