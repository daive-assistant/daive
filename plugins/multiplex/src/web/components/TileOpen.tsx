import { askOf, SessionRequest, SessionTile, sessionAtom, sessionEntriesAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useEffect, useRef } from "react"

/** Where the focus goes in an open tile once it can take it: its field, the card, or nowhere. */
export type TileFocus = "composer" | "request" | null

/** The attribute the core puts on a card's real `Allow`. */
export const ALLOW_SELECTOR = "[data-request-allow]"

/**
 * What the session asks me, at the bottom of the tile while its conversation has not arrived yet:
 * readable at once, its real `Allow` taking the focus when `focus` says so and a yes shows all it
 * allows (`askOf`), else the card. Once the conversation is drawn, its own card takes over.
 */
const PendingFirst = ({
  session,
  focus,
}: {
  readonly session: string
  readonly focus: boolean
}) => {
  const live = useAtomValue(sessionAtom(session)) ?? null
  const entries = useAtomValue(sessionEntriesAtom(session))
  const box = useRef<HTMLDivElement | null>(null)
  const request = live?.pending[0] ?? null
  const arrived = AsyncResult.isSuccess(entries)
  const shown = !arrived && live !== null && request !== null
  useEffect(() => {
    if (!shown || !focus || request === null) return
    const card = box.current?.querySelector<HTMLElement>("section") ?? null
    const target =
      askOf(request) === "simple"
        ? (box.current?.querySelector<HTMLElement>(ALLOW_SELECTOR) ?? card)
        : card
    target?.focus()
  }, [shown, focus, request])
  if (!shown || live === null || request === null) return null
  return (
    <div ref={box} className="shrink-0 border-t border-subtle p-2">
      <SessionRequest session={live} request={request.id} size="full" />
    </div>
  )
}

/**
 * An open tile: the session's whole conversation and its field (`Host.SessionTile`), filling the
 * tile. `focus`: its field takes the cursor (a typed digit, `Enter`), or the card of what it asks
 * me (its real `Allow` when a yes shows all it allows); `Escape` in the field leaves it and calls
 * `onEscape` instead of stopping the turn: on the wall, Escape steps back. Until the conversation
 * arrives, what it asks me is already readable at the bottom. `marksRead`: only the tile my hand
 * opened reads its session; one open by its size or a glance is shown without being read (no
 * toast while the window has the focus, nothing marked read).
 */
export const TileOpen = ({
  session,
  actions,
  focus,
  marksRead,
  onEscape,
}: {
  readonly session: string
  readonly actions: ReactNode
  readonly focus: TileFocus
  readonly marksRead: boolean
  readonly onEscape: () => void
}) => (
  <div className="flex min-h-0 flex-1 flex-col overflow-hidden motion-safe:animate-fade-in">
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <SessionTile
        session={session}
        actions={actions}
        fills
        focus={focus}
        onEscape={onEscape}
        marksRead={marksRead}
      />
    </div>
    <PendingFirst session={session} focus={focus === "request"} />
  </div>
)
