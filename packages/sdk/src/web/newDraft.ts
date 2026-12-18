import { useAtom } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { useState } from "react"
import { newDraftId } from "../contracts/index.ts"
import { currentQuery, currentRoute, navigate, queryOf, routeOf, usePath } from "./router.tsx"

const freshId = (): string => newDraftId(Date.now(), Math.random())

/**
 * The id the next draft started at an address of "New" will have (one per address: its query says
 * what it starts from). It stays while that draft is not made, so that coming back finds what I
 * typed and could not be written, and asking twice makes one draft.
 */
const nextDraftAtom = Atom.family((_path: string) =>
  Atom.make<string>(freshId()).pipe(Atom.keepAlive),
)

/** The new draft a page shows: the address of "New" it was opened at, and the id it will have. */
export interface HeldDraft {
  readonly path: string
  readonly id: string
}

/**
 * The address of "New" the page is open at, or `null` on a draft's own address (`inAddress`). The
 * address changes a moment before the page is given its parameters: there, the page still shows
 * the draft it holds, at the address `held` was opened at. Pure.
 */
export const openedAt = (
  held: HeldDraft | null,
  at: {
    readonly inAddress: string | null
    readonly path: string
    readonly leadsTo: (id: string) => string
  },
): string | null =>
  at.inAddress !== null
    ? null
    : held !== null && at.path === at.leadsTo(held.id)
      ? held.path
      : at.path

/** The draft an editor's page shows (`useDraftPage`). */
export interface DraftPage {
  readonly id: string
  /**
   * The query "New" was opened with (what the draft starts from), while its address is still that
   * of "New"; `null` at the draft's own address.
   */
  readonly start: URLSearchParams | null
  /**
   * Once the draft is made: its own address takes the place of "New" in the history, so that a
   * reload finds it and Back makes no other. Nothing moves when I already went elsewhere.
   */
  readonly onMade: () => void
}

/**
 * The page of a plugin's drafts, at "New" and at a draft's own address alike (two pages of one
 * `frame`, the same component). Opening "New" makes nothing: the editor shows under the id its
 * draft will have, and creates it under that id with my first change or my first message to
 * Claude; then `onMade` gives the page the draft's address, the editor staying as it is, the caret
 * with it. `inAddress`: the id in the page's parameters, `null` at "New". `leadsTo`: a draft's
 * address.
 */
export const useDraftPage = (
  inAddress: string | null,
  leadsTo: (id: string) => string,
): DraftPage => {
  const path = usePath()
  const [held, setHeld] = useState<HeldDraft | null>(null)
  const opened = openedAt(held, { inAddress, path, leadsTo })
  const [next, setNext] = useAtom(nextDraftAtom(opened ?? ""))
  const now = opened === null ? null : held?.path === opened ? held : { path: opened, id: next }
  if (now !== held) setHeld(now)
  const id = inAddress ?? now?.id ?? next
  return {
    id,
    start: opened === null ? null : queryOf(opened),
    onMade: () => {
      if (opened === null) return
      // Opening "New" again starts another draft.
      setNext((one) => (one === id ? freshId() : one))
      const still =
        currentRoute() === routeOf(opened) &&
        currentQuery().toString() === queryOf(opened).toString()
      if (still) navigate(leadsTo(id), { replace: true })
    },
  }
}
