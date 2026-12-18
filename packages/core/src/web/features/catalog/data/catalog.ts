import { isRunUnderWay, type Run, TargetRef } from "@daive/sdk/contracts"
import { DaiveClient, reconnecting, runAtom, watchAtom } from "@daive/sdk/web"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import type { DraftEdits } from "../model/draftModel.ts"

/** The catalog of the core: the SDK's subscription, one for the app and its plugins. */
export { catalogAtom } from "@daive/sdk/web"

/** The key of a list of refs, for the families below: families compare keys by value. */
export const refsKey = (refs: ReadonlyArray<TargetRef>): string => JSON.stringify(refs)
const refsOfKey = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Array(TargetRef)))
const refOfKey = Schema.decodeUnknownSync(Schema.fromJsonString(TargetRef))

/** Snapshots of targets, read again from their sources: what the launch dialog reads. */
export const targetsAtom = Atom.family((key: string) =>
  DaiveClient.runtime.atom(
    Effect.gen(function* () {
      const client = yield* DaiveClient
      return yield* client("ListTargets", { refs: refsOfKey(key) })
    }),
  ),
)

/**
 * Snapshots of targets, then again each time their plugin publishes a change: what the menus and
 * the next step read, so that they follow the target while I look at it. The launch dialog reads
 * `targetsAtom` instead: it re-reads on purpose, never under my hands.
 */
export const watchedTargetsAtom = Atom.family((key: string) =>
  watchAtom(DaiveClient, "WatchTargets", { refs: refsOfKey(key) }),
)

/** What every kind that parses makes of a typed reference (`team/api!42`, a URL): the palette's. */
export const parsedTargetsAtom = Atom.family((text: string) =>
  DaiveClient.runtime.atom(
    Effect.gen(function* () {
      const client = yield* DaiveClient
      return yield* client("ListParsedTargets", { text })
    }),
  ),
)

/** The links of a target, both directions, with their other ends. */
export const linksAtom = Atom.family((key: string) =>
  DaiveClient.runtime.atom(
    Effect.gen(function* () {
      const client = yield* DaiveClient
      return yield* client("ListLinks", { target: refOfKey(key) })
    }),
  ),
)

/**
 * The queue's facts, for the launch dialog's line of when it would start (`queueStartOf`):
 * followed only while a dialog reads it.
 */
export const launchQueueAtom = watchAtom(DaiveClient, "WatchQueue", undefined)

const noRunAtom: Atom.Atom<AsyncResult.AsyncResult<Run, unknown>> = Atom.make(
  AsyncResult.initial<Run, unknown>(),
)

/** The run `id` as its page reads it, for the run the dialog says it starts after; none for `null`. */
export const holderRunAtom = (
  id: string | null,
): Atom.Atom<AsyncResult.AsyncResult<Run, unknown>> => (id === null ? noRunAtom : runAtom(id))

export const launchAtom = DaiveClient.mutation("Launch")
/** My answer to a launch Claude drafted in a session: `Launch` or `Decline`. */
export const answerLaunchAtom = DaiveClient.mutation("AnswerLaunch")
export const launchReadsAtom = DaiveClient.mutation("ListLaunchReads")

/**
 * What I changed on the card of a launch Claude drafted (`requestKey` of its session and card),
 * kept in memory while the tab lives: going to another page and back keeps it. `null`: as Claude
 * wrote it.
 */
export const launchDraftAtom = Atom.family((_key: string) =>
  Atom.make<DraftEdits | null>(null).pipe(Atom.keepAlive),
)

/**
 * The first value `pick` finds in the run `id` as it changes, once it has one or is no longer
 * under way; `null` after 15 s, or when the run cannot be followed.
 */
const firstOfRun = <A>(
  id: string,
  pick: (run: { readonly sessions: ReadonlyArray<string>; readonly page: string | null }) => A,
  found: (value: A) => boolean,
) =>
  Effect.gen(function* () {
    const client = yield* DaiveClient
    // Followed again after a lost connection: the run may open its session meanwhile.
    return yield* reconnecting(client("WatchRun", { id })).pipe(
      Stream.filter((run) => found(pick(run)) || !isRunUnderWay(run.status)),
      Stream.runHead,
      Effect.map(Option.match({ onNone: () => null, onSome: (run) => pick(run) })),
      Effect.timeoutOrElse({ duration: "15 seconds", orElse: () => Effect.succeed(null) }),
      Effect.orElseSucceed(() => null),
    )
  })

/**
 * The first session a run opened, once it has (`null` if it ended without one, or took more than
 * 15 s): where "Create the session" leads. Kept alive: the dialog closes as it answers.
 */
export const sessionOfRunAtom = DaiveClient.runtime
  .fn<string>()((id) =>
    firstOfRun(
      id,
      (run) => run.sessions[0] ?? null,
      (session) => session !== null,
    ),
  )
  .pipe(Atom.keepAlive)

/**
 * The page of Daive a run leads to (`Run.page`), once it has one (`null` if it ended without one,
 * or took more than 15 s): where a launch of a kind that `opensPage` leads. Kept alive likewise.
 */
export const pageOfRunAtom = DaiveClient.runtime
  .fn<string>()((id) =>
    firstOfRun(
      id,
      (run) => run.page,
      (page) => page !== null,
    ),
  )
  .pipe(Atom.keepAlive)
