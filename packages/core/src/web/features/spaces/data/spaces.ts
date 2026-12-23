import type { SpaceDraftDocument, SpaceFollow, SpaceSummary } from "@daive/sdk/contracts"
import { attentionAtom, DaiveClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { thingLookupAtom } from "../../desk/index.ts"
import { type BoardQuery, EVERYTHING } from "../model/board.ts"
import { FOCUS, type Mode } from "../model/mode.ts"
import { FIRST_STAGE, type Stage } from "../model/places.ts"
import { readSeen, SEEN_KEY, type Seen } from "../model/seen.ts"
import { type Waiting, waitingIn } from "../model/waiting.ts"

/** How long a space stays read once I left it: jumping back shows it at once. */
const KEPT = "10 minutes"

/** Every space (`WatchSpaces`), in my order. */
export const spacesAtom = watchAtom(DaiveClient, "WatchSpaces", undefined).pipe(
  Atom.setIdleTTL(KEPT),
)

/** What the space `id` shows (`WatchSpace`). */
export const spaceViewAtom = Atom.family((id: string) =>
  watchAtom(DaiveClient, "WatchSpace", { id }).pipe(Atom.setIdleTTL(KEPT)),
)

/**
 * What a space following these would hold (`WatchSpacePreview`), by the JSON of them: read while it
 * is looked at, and no longer.
 */
export const spacePreviewAtom = Atom.family((follows: string) =>
  watchAtom(DaiveClient, "WatchSpacePreview", {
    follows: JSON.parse(follows) as ReadonlyArray<SpaceFollow>,
  }).pipe(Atom.setIdleTTL("2 seconds")),
)

const NO_SPACES: ReadonlyArray<SpaceSummary> = []

/** The spaces not put aside: the tabs, in their order; none while unread. */
export const openSpacesAtom = Atom.make((get): ReadonlyArray<SpaceSummary> => {
  const spaces = get(spacesAtom)
  return AsyncResult.isSuccess(spaces)
    ? spaces.value.filter(({ space }) => !space.parked)
    : NO_SPACES
})

/** What waits for me in each open space, by its id, in the order of the tabs. */
export const waitingBySpaceAtom = Atom.make(
  (get): ReadonlyArray<{ readonly id: string; readonly waiting: ReadonlyArray<Waiting> }> => {
    const view = get(attentionAtom)
    const lookup = get(thingLookupAtom)
    const items = AsyncResult.isSuccess(view) ? view.value.items : []
    return get(openSpacesAtom).map((summary) => ({
      id: summary.space.id,
      waiting: waitingIn(summary, items, lookup),
    }))
  },
)

/** What waits for me in the space `id`. */
export const waitingInAtom = Atom.family((id: string) =>
  Atom.make(
    (get): ReadonlyArray<Waiting> =>
      get(waitingBySpaceAtom).find((one) => one.id === id)?.waiting ?? [],
  ),
)

/** The spaces I am making, the latest change first. */
export const spaceDraftsAtom = watchAtom(DaiveClient, "WatchSpaceDrafts", undefined).pipe(
  Atom.setIdleTTL(KEPT),
)

/** The draft `id` as its assistant follows it: its file, or gone. */
export const spaceDraftAtom = Atom.family((id: string) =>
  watchAtom(DaiveClient, "WatchSpaceDraft", { id }),
)

export const createSpaceAtom = DaiveClient.mutation("CreateSpace")
export const createSpaceDraftAtom = DaiveClient.mutation("CreateSpaceDraft")
export const writeSpaceDraftAtom = DaiveClient.mutation("WriteSpaceDraft")
export const discardSpaceDraftAtom = DaiveClient.mutation("DiscardSpaceDraft")
export const openSpaceAuthorAtom = DaiveClient.mutation("OpenSpaceAuthor")

/** What I typed of a draft and what of it is on disk (`saved`, of the digest `base`). */
export interface SpaceEditing {
  readonly document: SpaceDraftDocument
  readonly saved: SpaceDraftDocument
  readonly base: string | null
}

/** What the assistant of each draft holds while I am elsewhere; `null` until I change something. */
export const spaceEditingAtom = Atom.family((_draft: string) =>
  Atom.make<SpaceEditing | null>(null).pipe(Atom.keepAlive),
)

export const NO_TICKS: ReadonlyMap<string, string> = new Map()

/**
 * What I ticked in each draft for Buddy to start alone: the digest I saw, by `subjectKey`. In this
 * page alone: Claude writes the draft's file, and my yes is never read from there.
 */
export const spaceTicksAtom = Atom.family((_draft: string) =>
  Atom.make<ReadonlyMap<string, string>>(NO_TICKS).pipe(Atom.keepAlive),
)

export const saveSpaceAtom = DaiveClient.mutation("SaveSpace")
export const removeSpaceAtom = DaiveClient.mutation("RemoveSpace")
export const parkSpaceAtom = DaiveClient.mutation("ParkSpace")
export const keepSpaceRunAtom = DaiveClient.mutation("KeepSpaceRun")
export const openBuddyAtom = DaiveClient.mutation("OpenSpaceBuddy")
export const letAloneAtom = DaiveClient.mutation("LetSpaceAlone")
export const setBuddyAtom = DaiveClient.mutation("SetSpaceBuddy")

/** What the stage of each space shows: as I left it when I jump back. */
export const stageAtom = Atom.family((_space: string) =>
  Atom.make<Stage>(FIRST_STAGE).pipe(Atom.keepAlive),
)

/** What the list of each space shows of it. */
export const boardQueryAtom = Atom.family((_space: string) =>
  Atom.make<BoardQuery>(EVERYTHING).pipe(Atom.keepAlive),
)

/** What `.` led to last, so that it goes on to the next one. */
export const lastWaitingAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)

/** The space I look at while I hold its key, `null` for none. */
export const peekedAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)

/** The space whose form is open, by its id; `null` when closed. */
export const spaceFormAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive)

/** Where I was in each mode: switching goes back there. */
export const modePathsAtom = Atom.make<Readonly<Record<Mode, string>>>({
  build: "/",
  focus: FOCUS,
}).pipe(Atom.keepAlive)

const stored = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    // A browser that keeps nothing starts again at the next load.
  }
}

const LIVE_KEY = "daive.focus.live"

/** Whether what happens live shows on the right; `null` until I choose: where there is room. */
export const liveShownAtom = Atom.make<boolean | null>(
  stored(LIVE_KEY) === null ? null : stored(LIVE_KEY) === "true",
).pipe(Atom.keepAlive)

export const keepLiveShown = (shown: boolean) => keep(LIVE_KEY, String(shown))

/** When I last left the space `id`, `null` when never. */
export const leftAt = (id: string): number | null => readSeen(stored(SEEN_KEY))[id] ?? null

/** I leave the space `id` now. */
export const keepLeft = (id: string, at: number) => {
  const seen: Seen = { ...readSeen(stored(SEEN_KEY)), [id]: at }
  keep(SEEN_KEY, JSON.stringify(seen))
}
