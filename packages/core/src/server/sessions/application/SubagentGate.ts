import {
  Deny,
  type PermissionDecision,
  PermissionRequest,
  Refused,
  type Session,
  type SessionSpec,
  SessionsMessages,
  type SubagentDraft,
  type Text,
} from "@daive/sdk/contracts"
import { Effect, Predicate, type Semaphore } from "effect"
import { SUBAGENT_TEXTS } from "../domain/ModelTexts.ts"
import { calledKeyOf, callInputOf, gateOf } from "../domain/subagents.ts"
import type { AgentCall, AgentGate, AskOutcome } from "../ports/ClaudeCode.ts"
import type { OfferedSubagent, SessionSubagents } from "../ports/SessionSubagents.ts"
import type { OfferedInLetter } from "./SessionInbox.ts"

/** The tool of Claude Code that starts a subagent. */
export const AGENT_TOOL = "Agent"

/**
 * A pass: one call of a key starts without a card. It holds the task I gave it (my yes to a parked
 * card), and is armed by the turn it is for, which drops it when it ends.
 */
export interface SubagentPass {
  readonly prompt: string | null
  armed: boolean
  /**
   * Given by a letter whose offer starts alone: what it uses up once it starts (`aloneUsed`), and
   * the label of the event that lets it, as its row says it.
   */
  readonly alone?: { readonly uses: ReadonlyArray<string>; readonly event: Text }
}

/** What a process of the session was opened with: the keys Claude Code knows, those it shadows. */
export interface GatedProcess {
  readonly subagents: ReadonlyArray<OfferedSubagent>
  readonly shadowed: ReadonlySet<string>
}

/** What the gate reads and keeps of a session Daive holds (its `Held`). */
export interface GatedSession {
  readonly session: Session
  readonly spec: SessionSpec
  readonly process: GatedProcess | null
  /** The passes, by key. */
  readonly passes: Map<string, SubagentPass>
  /** What the letters of the turn under way offered, by key: the latest of each. */
  readonly offers: Map<string, OfferedInLetter>
  /**
   * The calls of `Agent` the gate let through, on a pass or on my yes to their card, by their
   * `tool_use` id: their key. A call that only got a card is not there.
   */
  readonly gated: Map<string, string>
  /** One call judged at a time: a pass serves one. */
  readonly gateLock: Semaphore.Semaphore
}

const DENY_FAILED: AgentGate = { _tag: "Deny", reason: SUBAGENT_TEXTS.failed }

const inputOf = (input: unknown): Readonly<Record<string, unknown>> =>
  Predicate.isObject(input) ? (input as Readonly<Record<string, unknown>>) : {}

const textOf = (value: unknown): string => (typeof value === "string" ? value : "")

/** The key of Daive a request of `Agent` names in `one`'s process, if it names one it judges. */
const judgedKeyOf = (one: GatedSession, request: Pick<PermissionRequest, "tool" | "input">) => {
  const process = one.process
  if (request.tool !== AGENT_TOOL || process === null) return null
  const key = calledKeyOf(inputOf(request.input))
  if (key === null || process.shadowed.has(key)) return null
  return process.subagents.some((it) => it.key === key) ? key : null
}

const goneOf = (key: string) =>
  new Refused({ message: SessionsMessages.text("subagentGone", { key }) })

/** What a card shows of an offered subagent: its info, without how Claude Code knows it. */
const infoOf = ({ look: _look, ...info }: OfferedSubagent) => info

/**
 * The one door my actions as subagents go through (`SubagentGate`): every call of `Agent` Claude
 * makes in a session, before Claude Code decides. A call of a key Daive gave the process is
 * refused from a subagent and when it is no longer offered, let through on a pass, and asked of me
 * otherwise, on a card that shows the task Claude gives it, and the event of the letter that
 * offered it. What it is told is read on its target at the call, never in its definition.
 * `markOutside` marks the session once an input of trust `outside` was rendered; `startedAlone`
 * keeps what a letter's pass used up, and says it started alone.
 */
export const makeSubagentGate = <S extends GatedSession>(
  subagents: SessionSubagents["Service"],
  markOutside: (one: S) => Effect.Effect<void>,
  startedAlone: (
    one: S,
    info: OfferedSubagent,
    alone: NonNullable<SubagentPass["alone"]>,
  ) => Effect.Effect<void>,
) => {
  /** What `key` is offered as now in `one`, `null` once it is not. */
  const offeredNow = (one: S, key: string) =>
    Effect.map(
      subagents.offered(one.session, one.spec),
      (all) => all.find((it) => it.key === key) ?? null,
    )

  /** The input a call of `key` goes on with, its task `asked`; refused once it is gone. */
  const rendered = (one: S, key: string, asked: string, input: Readonly<Record<string, unknown>>) =>
    Effect.gen(function* () {
      const info = yield* offeredNow(one, key)
      if (info === null) return yield* goneOf(key)
      const brief = yield* subagents.brief(one.session, one.spec, key)
      if (brief.outside) yield* markOutside(one)
      return {
        info,
        input: callInputOf(key, info.where, brief.text, asked, input, brief.foreground),
      }
    })

  /** The gate's answer on `call` in `one`, its hook's. Whatever fails refuses the call. */
  const gate = (one: S, call: AgentCall): Effect.Effect<AgentGate> =>
    one.gateLock
      .withPermits(1)(
        Effect.gen(function* () {
          const key = judgedKeyOf(one, { tool: AGENT_TOOL, input: call.input })
          const process = one.process
          if (key === null || process === null) return { _tag: "NotOurs" } as const
          const offered = yield* subagents.offered(one.session, one.spec)
          const passes = new Set(
            [...one.passes].flatMap(([passed, pass]) => (pass.armed ? [passed] : [])),
          )
          const verdict = gateOf(call, {
            opened: new Set(process.subagents.map((it) => it.key)),
            shadowed: process.shadowed,
            offered: new Set(offered.map((it) => it.key)),
            passes,
          })
          switch (verdict._tag) {
            case "NotOurs":
            case "Deny":
              return verdict
            case "Ask":
              // Not yet through: only my yes to its card lets it (`allowed`), under its live id.
              return { _tag: "Ask" } as const
            case "Pass": {
              // Consumed before it is used: a second call of the same key asks.
              const pass = one.passes.get(key)
              one.passes.delete(key)
              const { info, input } = yield* rendered(
                one,
                key,
                pass?.prompt ?? textOf(call.input.prompt),
                call.input,
              )
              one.gated.set(call.toolUse, key)
              // An event let it start alone: once per target until I write.
              if (pass?.alone !== undefined) yield* startedAlone(one, info, pass.alone)
              return { _tag: "Allow", input } as const
            }
          }
        }),
      )
      .pipe(Effect.catchCause(() => Effect.succeed(DENY_FAILED)))

  /** `request` with what its card shows, when it is a call of one of my actions as a subagent. */
  const draftOf = (one: S, request: PermissionRequest) =>
    Effect.gen(function* () {
      const key = judgedKeyOf(one, request)
      const process = one.process
      if (key === null || process === null) return request
      const now = yield* offeredNow(one, key)
      const known = now ?? process.subagents.find((it) => it.key === key)
      if (known === undefined) return request
      const input = inputOf(request.input)
      // The latest letter of this turn that offered it: what its card says it came after.
      const offer = one.offers.get(key)
      const draft: SubagentDraft = {
        ...infoOf(known),
        says: textOf(input.description),
        asked: textOf(input.prompt),
        because: offer === undefined ? null : offer.because,
        aloneUsed: offer?.aloneUsed ?? false,
        gone: now === null,
      }
      // Never "always": each call is its own card.
      return new PermissionRequest({ ...request, grants: [], subagent: draft })
    })

  /**
   * What Claude Code gets of my yes to the live card `request`: the call with the task as the card
   * shows it (`prompt`, mine when I changed it), rendered now. Refused once it is gone. `toolUse`
   * is the live call's own id (`canUseTool`'s `toolUseID`), never that of a card it revived.
   */
  const allowed = (
    one: S,
    request: PermissionRequest,
    toolUse: string,
    prompt: string | undefined,
  ): Effect.Effect<AskOutcome, Refused> =>
    Effect.gen(function* () {
      const draft = request.subagent
      if (draft === undefined) return yield* goneOf("")
      const { input } = yield* rendered(
        one,
        draft.key,
        prompt ?? draft.asked,
        inputOf(request.input),
      )
      one.gated.set(toolUse, draft.key)
      return { _tag: "AllowWith", input } as const
    })

  /** What Claude Code gets of my no to the live card of a subagent: my reason, as Claude reads it. */
  const declined = (reason: string) => new Deny({ reason: SUBAGENT_TEXTS.declined(reason.trim()) })

  /**
   * My answer to the parked card `request`: no wait holds it (Claude would write its call again).
   * A yes gives a pass with my task, for the turn its message opens; either way, what Claude is
   * sent. Refused for a yes once it is gone.
   */
  const answerParked = (
    one: S,
    request: PermissionRequest,
    decision: PermissionDecision,
  ): Effect.Effect<string, Refused> =>
    Effect.gen(function* () {
      const draft = request.subagent
      if (draft === undefined) return yield* goneOf("")
      if (decision._tag === "Deny")
        return SUBAGENT_TEXTS.parkedNo(draft.key, decision.reason.trim())
      if ((yield* offeredNow(one, draft.key)) === null) return yield* goneOf(draft.key)
      const prompt = decision._tag === "Allow" ? (decision.prompt ?? draft.asked) : draft.asked
      one.passes.set(draft.key, { prompt, armed: false })
      return SUBAGENT_TEXTS.parkedYes(draft.key)
    })

  return { gate, draftOf, allowed, declined, answerParked } as const
}
