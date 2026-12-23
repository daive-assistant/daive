import {
  Allow,
  changesOf,
  Deny,
  type DraftChange,
  hereOf,
  LAUNCH_TARGETS_AT_MOST,
  LAUNCH_WHY_AT_MOST,
  type LabelledRef,
  type LaunchAnswer,
  type LaunchDraft,
  LaunchMessages,
  LaunchRefused,
  type LaunchRequest,
  launchableFromSession,
  type Refused,
  type Run,
  requestsOf,
  type Session,
  SessionsMessages,
  subjectKey,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { Context, Effect, Layer, Option, Stream, SubscriptionRef } from "effect"
import { Catalog, Planner } from "../../catalog/index.ts"
import { grantOf } from "../domain/grants.ts"
import { englishReader, LAUNCH_TEXTS, needsEnglish } from "../domain/launchTexts.ts"
import { cardAsks, workspaceTargetOf } from "../domain/sessionRuns.ts"
import { LaunchAlone } from "../ports/LaunchAlone.ts"
import { LinkedSessions } from "../ports/LinkedSessions.ts"
import { Launcher } from "./Launcher.ts"
import { namedInputs } from "./namedInputs.ts"
import { RunStore } from "./RunStore.ts"

/** What Claude asks of `core_launch`, decoded. */
export interface LaunchArgs {
  readonly action: string
  readonly targets?: ReadonlyArray<string> | undefined
  readonly inputs?: Readonly<Record<string, Value>> | undefined
  readonly why: string
}

/** What my yes launched for a call that still waits, until its handler reads it. */
export interface Launched {
  readonly runs: ReadonlyArray<Run>
  readonly changed: ReadonlyArray<DraftChange>
  readonly note?: string
}

/** A refusal of the card as the card shows it. */
const refusedCard = (message: Text) => new LaunchRefused({ needs: [], message })

/**
 * The launches Claude asks for from a session I opened, and my answer to them:
 * - `draftOf`: what `core_launch` asked, planned by the server as the launcher would (each target
 *   read with the catalog's `parse`, the session's workspace by default, as the target of an action
 *   on a workspace Claude named none for, and its folder for `Here`). What the card asks me as a
 *   field (`cardAsks`: a value, the workspace, a read, a target to read again) stays on the card,
 *   unplanned; any other need is refused to Claude, in English, so that it corrects its call;
 * - `answer`: my answer to the card (`AnswerLaunch`), through the session's request (`settle`), so
 *   that nobody else answers it meanwhile: `Launch` launches every request with `launchAll`, from
 *   the session, its grant narrowed for Claude, `tell: "wake"`; a card whose runs exist already
 *   (a restart at the wrong moment) gives those, never a second launch. `Decline` launches nothing.
 * - `alone`: launches a draft with no card when I let the session do so (`LaunchAlone`, Buddy in
 *   its space): every run planned, none missing, `rule` behind them. A refusal of the launcher
 *   falls back on the card, which says why.
 * - `taken`: what my yes launched for a call that still waits, read once by its handler.
 * - `launchMine`: my own launch from the session's composer (`Launch` with `tell`): a root from the
 *   session (`by: "me"`, no card), my grant, owing it `tell`.
 */
export class SessionLaunches extends Context.Service<
  SessionLaunches,
  {
    readonly draftOf: (
      args: LaunchArgs,
      session: Session,
    ) => Effect.Effect<LaunchDraft, { readonly message: string }>
    readonly answer: (
      session: string,
      card: string,
      answer: LaunchAnswer,
    ) => Effect.Effect<ReadonlyArray<Run>, LaunchRefused | Refused>
    readonly alone: (draft: LaunchDraft, session: string, card: string) => Effect.Effect<boolean>
    readonly taken: (card: string) => Effect.Effect<Launched | undefined>
    readonly launchMine: (
      request: LaunchRequest,
      tell: "wake" | "next",
    ) => Effect.Effect<Run, LaunchRefused>
  }
>()("@daive/core/server/runs/SessionLaunches") {
  static readonly layer = Layer.effect(
    SessionLaunches,
    Effect.gen(function* () {
      const catalog = yield* Catalog
      const planner = yield* Planner
      const sessions = yield* LinkedSessions
      const launcher = yield* Launcher
      const store = yield* RunStore
      const allowed = yield* LaunchAlone
      const english = englishReader()
      /** What my yes launched, by card, for a call that still waits for it. */
      const kept = new Map<string, Launched>()

      /** The target `text` names (`team/api!42`, a URL), or why Claude must name it otherwise. */
      const targetOf = (text: string) =>
        Effect.gen(function* () {
          const found = yield* catalog.parse(text)
          const [only] = found
          if (only === undefined)
            return yield* Effect.fail({ message: LAUNCH_TEXTS.unknownTarget(text) })
          if (found.length > 1) {
            const kinds = [...new Set(found.map((one) => one.ref.kind))].join(", ")
            return yield* Effect.fail({ message: LAUNCH_TEXTS.ambiguous(text, kinds) })
          }
          return { kind: only.ref.kind, id: only.ref.id, label: only.label } satisfies LabelledRef
        })

      const draftOf = Effect.fn("runs.SessionLaunches.draftOf")(function* (
        args: LaunchArgs,
        session: Session,
      ) {
        const snapshot = Option.getOrUndefined(yield* Stream.runHead(catalog.snapshot))
        // Listed actions alone, never the core's `session` kind nor a kind of subagents.
        const kinds = snapshot?.actionKinds ?? []
        const launchable = snapshot?.launchables.find(
          (one) => subjectKey(one.subject) === args.action && launchableFromSession(one, kinds),
        )
        if (launchable === undefined) {
          return yield* Effect.fail({ message: LAUNCH_TEXTS.unknownAction(args.action) })
        }
        const texts = args.targets ?? []
        if (texts.length > LAUNCH_TARGETS_AT_MOST) {
          return yield* Effect.fail({ message: LAUNCH_TEXTS.tooMany(LAUNCH_TARGETS_AT_MOST) })
        }
        if (session.grant.depth <= 0) return yield* Effect.fail({ message: LAUNCH_TEXTS.tooDeep })
        const targets: Array<LabelledRef> = []
        for (const text of texts) targets.push(yield* targetOf(text))
        // An action on a workspace Claude named none for: the session's, when it is in one.
        const ref = targets.length === 0 ? workspaceTargetOf(launchable, session) : null
        if (ref !== null) {
          const [found] = yield* catalog.lookup([ref])
          targets.push({
            ...ref,
            label: found?._tag === "Found" ? found.snapshot.label : ref.id,
          })
        }
        const inputs = yield* namedInputs(launchable.inputs, args.inputs ?? {}, catalog.parse)
        const here = hereOf(session)
        const planned: Array<LaunchDraft["planned"][number]> = []
        for (const request of requestsOf(launchable, targets, inputs, session)) {
          const prepared = yield* planner.prepare(request, undefined, [], here)
          if (prepared.unlisted) {
            return yield* Effect.fail({ message: LAUNCH_TEXTS.unknownAction(args.action) })
          }
          const { plan } = prepared
          if (plan.needs.length > 0 || plan.request === null || plan.placement === null) {
            // The card asks me what is missing: this one is planned again once I gave it.
            if (plan.needs.length > 0 && plan.needs.every(cardAsks)) continue
            return yield* Effect.fail({
              message: needsEnglish(plan.needs, LaunchMessages.text("refused"), english),
            })
          }
          planned.push({
            request: { ...plan.request, session: session.id },
            placement: plan.placement,
          })
        }
        // Not as I approved it: my yes to Claude's card runs it unapproved, each write asking.
        const kind = Option.getOrUndefined(yield* Effect.option(catalog.kindOf(launchable.subject)))
        const unapproved =
          kind?.unapproved === undefined ? false : yield* kind.unapproved(launchable.subject.name)
        return {
          subject: launchable.subject,
          label: launchable.label,
          why: args.why.slice(0, LAUNCH_WHY_AT_MOST),
          asked: { inputs, targets },
          planned,
          outside: session.readOutside,
          ...(unapproved ? { unapproved: true } : {}),
        } satisfies LaunchDraft
      })

      /** The runs already launched from the card `card` of `session`, oldest first. */
      const launchedFrom = (session: string, card: string) =>
        Effect.map(SubscriptionRef.get(store.runs), (runs) =>
          [...runs.values()]
            .filter(
              (run) =>
                run.launchedBy._tag === "Session" &&
                run.launchedBy.session === session &&
                run.launchedBy.toolUse === card,
            )
            .toSorted((a, b) => a.createdAt - b.createdAt),
        )

      const answer = Effect.fn("runs.SessionLaunches.answer")(function* (
        session: string,
        card: string,
        given: LaunchAnswer,
      ) {
        if (given._tag === "Decline") {
          return yield* sessions.settle(
            session,
            card,
            () => Effect.succeed([] as ReadonlyArray<Run>),
            () => new Deny({ reason: given.reason }),
          )
        }
        return yield* sessions.settle(
          session,
          card,
          ({ request, live }) =>
            Effect.gen(function* () {
              const draft = request.launch
              if (draft === undefined) {
                return yield* refusedCard(SessionsMessages.text("notAsked"))
              }
              // Already launched, and the card came back (a restart at the wrong moment).
              const already = yield* launchedFrom(session, card)
              if (already.length > 0) return already
              const key = subjectKey(draft.subject)
              if (given.requests.some((one) => subjectKey(one.subject) !== key)) {
                return yield* refusedCard(LaunchMessages.text("refused"))
              }
              const held = yield* sessions
                .get(session)
                .pipe(Effect.mapError(() => refusedCard(LaunchMessages.text("sessionGone"))))
              const requests = given.requests.map((one) => ({ ...one, session }))
              const runs = yield* launcher.launchAll(
                requests,
                { _tag: "Session", session, toolUse: card, by: "claude" },
                {
                  tell: "wake",
                  outside: held.readOutside,
                  grant: grantOf({
                    _tag: "Claude",
                    session: held.grant,
                    mode: held.permissionMode,
                  }),
                },
              )
              if (live) {
                const note = given.note?.trim() ?? ""
                // A target I picked is named as the run that took it names it.
                const labels = new Map(
                  runs.flatMap((run) =>
                    Object.values(run.targets)
                      .flat()
                      .map((ref) => [`${ref.kind}:${ref.id}`, ref.label] as const),
                  ),
                )
                kept.set(card, {
                  runs,
                  changed: changesOf(draft, requests, { labels, workspace: held.workspace }),
                  ...(note === "" ? {} : { note }),
                })
              }
              return runs
            }),
          () => new Allow(),
        )
      })

      const alone = Effect.fn("runs.SessionLaunches.alone")(function* (
        draft: LaunchDraft,
        session: string,
        card: string,
      ) {
        const wanted = Math.max(1, draft.asked.targets.length)
        if (draft.planned.length !== wanted || draft.unapproved === true) return false
        const held = yield* Effect.option(sessions.get(session))
        if (Option.isNone(held)) return false
        if (!(yield* allowed.take(held.value, draft))) return false
        const launched = yield* launcher
          .launchAll(
            draft.planned.map(({ request }) => ({ ...request, session })),
            { _tag: "Session", session, toolUse: card, by: "claude" },
            {
              tell: "wake",
              outside: held.value.readOutside,
              grant: grantOf({
                _tag: "ClaudeAlone",
                session: held.value.grant,
                mode: held.value.permissionMode,
              }),
            },
          )
          .pipe(Effect.option)
        if (Option.isNone(launched)) return false
        kept.set(card, { runs: launched.value, changed: [] })
        return true
      })

      const launchMine = Effect.fn("runs.SessionLaunches.launchMine")(function* (
        request: LaunchRequest,
        tell: "wake" | "next",
      ) {
        const session = request.session
        const gone = refusedCard(LaunchMessages.text("sessionGone"))
        if (session === undefined) return yield* gone
        yield* sessions.get(session).pipe(Effect.mapError(() => gone))
        // I wrote this launch myself: my grant, my inputs as I typed them.
        const [run] = yield* launcher.launchAll(
          [request],
          { _tag: "Session", session, toolUse: null, by: "me" },
          { tell, outside: false, grant: grantOf({ _tag: "Me" }) },
        )
        return run === undefined ? yield* refusedCard(LaunchMessages.text("refused")) : run
      })

      return SessionLaunches.of({
        draftOf,
        answer,
        alone,
        launchMine,
        taken: Effect.fn("runs.SessionLaunches.taken")((card: string) =>
          Effect.sync(() => {
            const launched = kept.get(card)
            kept.delete(card)
            return launched
          }),
        ),
      })
    }),
  )
}
