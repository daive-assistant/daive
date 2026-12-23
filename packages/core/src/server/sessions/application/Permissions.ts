import {
  type OperationPreview,
  PermissionRequest,
  type Session,
  type Text,
} from "@daive/sdk/contracts"
import type { SessionCall, SessionTool } from "@daive/sdk/server"
import { Effect, type Schema } from "effect"
import { SESSION_MODEL_TEXTS } from "../domain/ModelTexts.ts"
import type { AskOutcome } from "../ports/ClaudeCode.ts"
import type { CoreTool } from "./CoreTool.ts"

/**
 * Confirmation and outside text. A call to a tool Daive gave the
 * session goes through here, whatever the session's mode says:
 *
 * - a tool with `confirm` asks the person first, with its preview (each call its `when` keeps,
 *   judged on the call as it is made); its handler reads `asked` for a call they said yes to;
 * - a call a confirmation that `acts` outside keeps is a write: held in a dry run, refused when
 *   nobody is behind the session;
 * - a tool that `writes` asks at every call, its `when` aside: it declares `confirm`
 *   (`ToolRegistry.register` refuses one that does not), whatever the session's grant;
 * - a tool with `secret` always asks too, its request naming the secret (`PermissionRequest.
 *   secret`): the person types it on the vault's own page, then their card allows the call; the
 *   value never comes here. Declined, the call fails with why;
 * - in a dry run (`Session.grant.shadow`), a tool that `writes` is held, before anything else: its
 *   preview is made (a failure is the same as in a live run), the call is kept (`hold`) and Claude
 *   reads that it was not sent. Neither a card nor its handler: nothing leaves. A tool that asks a
 *   secret, or confirms without writing nor acting outside, keeps its card;
 * - a tool that `writes` is refused, before any preview, in a session nobody is behind
 *   (`refusedForSession`, read on the session's own grant: right even once its run is purged);
 * - none can be "always allowed": their request says it would allow nothing more;
 * - a tool of trust `outside` that returned marks the session, for good;
 * - before all this, a tool's own `refuse` may turn the call down, so that no preview is ever
 *   asked for it;
 * - a tool of the core's own that carries a launch draft (`CoreTool.draft`) always asks, with the
 *   draft and never a grant, under the call's own id: my answer launches (`AnswerLaunch`), and the
 *   handler runs once it did.
 *
 * The rule is kept in the tool's handler rather than in Claude Code's permission callback, so that
 * no permission mode ("Auto" included) can let such a call through.
 */

// biome-ignore lint/suspicious/noExplicitAny: a tool of any parameters
type AnyTool = SessionTool<any>

/** What names the secret a call of `tool` asks the person for, if it asks for one. */
const secretOf = (tool: AnyTool) => tool.secret

/**
 * Whether every call of `tool` waits for the person's yes, whatever the mode and the session's
 * grant, without looking at the call: a tool that writes, one that asks a secret, and one whose
 * confirmation has no `when`.
 */
export const mustConfirm = (tool: AnyTool): boolean =>
  tool.writes === true ||
  secretOf(tool) !== undefined ||
  (tool.confirm !== undefined && tool.confirm.when === undefined)

/** Whether `tool`'s own confirmation asks for this call. */
const asksToConfirm = (
  tool: AnyTool,
  args: unknown,
  call: SessionCall,
): Effect.Effect<boolean, { readonly message: string }> => {
  const confirm = tool.confirm
  if (tool.writes === true) return Effect.succeed(true)
  if (confirm === undefined) return Effect.succeed(false)
  if (confirm.when === undefined) return Effect.succeed(true)
  // `reason` is the plugin's English sentence for a model.
  return confirm
    .when(args as never, call)
    .pipe(Effect.mapError((error) => ({ message: error.reason })))
}

/**
 * Whether a write from `session` is refused outright, before any card: nobody is behind it. The
 * one question both doors ask (a session's tool, an operation's), on the session's own grant.
 */
export const refusedForSession = (session: Pick<Session, "grant">): boolean =>
  session.grant.behind === "nobody"

/** Whether what `tool` returns marks the session `readOutside`. */
export const marksOutside = (tool: AnyTool): boolean => tool.trust === "outside"

/** What a confirmed call shows: its preview, and no grant (never "always allowed"). */
export const confirmRequestOf = (input: {
  readonly id: string
  readonly name: string
  readonly args: unknown
  readonly preview: PermissionRequest["preview"]
  /** The tool's own words for a yes and a no. */
  readonly words?: { readonly allow?: Text | undefined; readonly deny?: Text | undefined }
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
    ...(input.words?.allow === undefined ? {} : { yes: input.words.allow }),
    ...(input.words?.deny === undefined ? {} : { no: input.words.deny }),
    ...(input.secret === undefined ? {} : { secret: input.secret }),
  })

/** A launch card: its draft, no grant, no preview (`PermissionRequest.launch`). */
export const launchRequestOf = (input: {
  readonly id: string
  readonly name: string
  readonly args: unknown
  readonly launch: NonNullable<PermissionRequest["launch"]>
}): PermissionRequest =>
  new PermissionRequest({
    id: input.id,
    tool: input.name,
    input: input.args,
    title: null,
    reason: null,
    preview: null,
    grants: [],
    launch: input.launch,
  })

export interface GuardedCall {
  readonly tool: AnyTool
  /** It is the core's own (`"mine"`): only then may it carry a launch draft. */
  readonly mine?: boolean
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
  /**
   * Keeps a write of a dry run for the person to read, never sending it (`WouldDos.hold`): its
   * preview, or what was asked. Left out, a dry run's write is refused.
   */
  readonly hold?: (held: {
    readonly preview: OperationPreview | null
    readonly input: unknown
  }) => Effect.Effect<void>
}

/** Whether a call of `tool` from `session` is held rather than made: a write in a dry run. */
export const heldInDryRun = (tool: AnyTool, session: Pick<Session, "grant">): boolean =>
  tool.writes === true && session.grant.shadow

/** Runs a call of a tool of Daive with the rules above. What fails is what the model reads. */
export const guarded = (guard: GuardedCall): Effect.Effect<unknown, { readonly message: string }> =>
  Effect.gen(function* () {
    const { tool, call } = guard
    const previewed = tool.confirm
      ?.preview(guard.args, call)
      .pipe(
        Effect.mapError((error) => ({ message: SESSION_MODEL_TEXTS.previewFailed(error.reason) })),
      )
    /** What a dry run does with a write: it shows what it would have written. Nothing leaves. */
    const held = Effect.gen(function* () {
      const hold = guard.hold
      if (hold === undefined) return yield* Effect.fail({ message: SESSION_MODEL_TEXTS.notHeld })
      const preview = previewed === undefined ? null : yield* previewed
      yield* hold({ preview, input: guard.args })
      return SESSION_MODEL_TEXTS.heldTool
    })
    // Whoever is behind it, before the refusal of nobody.
    if (heldInDryRun(tool, call.session)) return yield* held
    if (tool.writes === true && refusedForSession(call.session)) {
      return yield* Effect.fail({ message: SESSION_MODEL_TEXTS.nobodyBehindWrite })
    }
    const refusal = tool.refuse === undefined ? null : yield* tool.refuse(call)
    if (refusal !== null) return yield* Effect.fail({ message: refusal })
    // biome-ignore lint/suspicious/noExplicitAny: a tool of any parameters
    const core = guard.mine === true ? (tool as CoreTool<any>) : undefined
    if (core?.draft !== undefined) {
      const draft = yield* core.draft(guard.args, call)
      // The card's id is the call's, so that it stands under its line; drawn when there is none.
      const card = call.toolUse ?? guard.requestId
      const alone = { ...call, toolUse: card, markOutside: guard.markOutside }
      // The person let this session launch it alone: no card, and the call goes on as after a yes.
      if (core.alone !== undefined && (yield* core.alone(draft, alone))) {
        return yield* tool.handler(guard.args, alone)
      }
      const outcome = yield* guard.ask(
        launchRequestOf({ id: card, name: guard.name, args: guard.args, launch: draft }),
      )
      switch (outcome._tag) {
        case "Parked":
          return yield* Effect.fail({
            message: core.unlaunched?.parked ?? SESSION_MODEL_TEXTS.notConfirmed,
          })
        case "Deny":
          return yield* Effect.fail({
            message:
              core.unlaunched?.declined(outcome.reason) ??
              SESSION_MODEL_TEXTS.declined(outcome.reason),
          })
        default:
          return yield* tool.handler(guard.args, {
            ...call,
            toolUse: card,
            markOutside: guard.markOutside,
          })
      }
    }
    const confirms = yield* asksToConfirm(tool, guard.args, call)
    // A call that acts outside, of a tool that does not always: the rules of a write, now.
    if (confirms && tool.writes !== true && tool.confirm?.acts === true) {
      if (call.session.grant.shadow) return yield* held
      if (refusedForSession(call.session)) {
        return yield* Effect.fail({ message: SESSION_MODEL_TEXTS.nobodyBehindWrite })
      }
    }
    const asks = confirms || secretOf(tool) !== undefined
    if (asks) {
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
      const preview = previewed === undefined || !confirms ? null : yield* previewed
      const outcome = yield* guard.ask(
        confirmRequestOf({
          id: guard.requestId,
          name: guard.name,
          args: guard.args,
          preview,
          ...(tool.confirm === undefined ? {} : { words: tool.confirm }),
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
    const result = yield* tool.handler(guard.args, {
      ...call,
      markOutside: guard.markOutside,
      ...(asks ? { asked: true } : {}),
    })
    if (marksOutside(tool)) yield* guard.markOutside
    return result
  })
