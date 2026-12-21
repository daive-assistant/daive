import type { GlimpseRow, SessionGlimpse } from "@daive/sdk/contracts"
import { DaiveClient, reconnecting } from "@daive/sdk/web"
import { Effect, Stream } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"

/** The last value the server sent of each session that has lines. */
export type Glimpses = ReadonlyMap<string, ReadonlyArray<GlimpseRow>>

const NO_GLIMPSES: Glimpses = new Map()

/**
 * `held` with what the server sent of one session: a session without lines is gone from it, every
 * other keeps its very array, so that what reads one session draws again only when it changed.
 */
export const glimpsesAfter = (held: Glimpses, glimpse: SessionGlimpse): Glimpses => {
  if (glimpse.lines.length === 0 && !held.has(glimpse.id)) return held
  const next = new Map(held)
  if (glimpse.lines.length === 0) next.delete(glimpse.id)
  else next.set(glimpse.id, glimpse.lines)
  return next
}

/**
 * The last things each session did (`WatchGlimpses`): the last element of each session kept (the
 * server sends one per session that changed), subscribed again once the connection is back. Not
 * kept alive: it closes when nothing draws a glimpse, and the server stops its reader after it.
 */
export const glimpsesAtom = DaiveClient.runtime.atom(
  reconnecting(
    Stream.unwrap(
      Effect.gen(function* () {
        const client = yield* DaiveClient
        return client("WatchGlimpses", undefined)
      }),
    ),
  ).pipe(Stream.scan(() => NO_GLIMPSES, glimpsesAfter)),
  { initialValue: NO_GLIMPSES },
)

const NO_LINES: ReadonlyArray<GlimpseRow> = []

/** The lines of the session `id`: the same array until it sends others; none until it does. */
export const glimpseLinesAtom = Atom.family((id: string) =>
  Atom.make((get): ReadonlyArray<GlimpseRow> => {
    const glimpses = get(glimpsesAtom)
    return (AsyncResult.isSuccess(glimpses) ? glimpses.value.get(id) : undefined) ?? NO_LINES
  }),
)
