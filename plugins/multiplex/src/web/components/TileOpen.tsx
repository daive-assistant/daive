import { SessionTile } from "@daive/sdk/web"
import type { ReactNode } from "react"

/**
 * An open tile: the session's whole conversation and its field (`Host.SessionTile`), filling the
 * tile. `write`: its field takes the cursor (a typed digit, `Enter`); `Escape` in the field leaves
 * it and calls `onEscape` instead of stopping the turn: on the wall, Escape steps back.
 */
export const TileOpen = ({
  session,
  actions,
  write,
  onEscape,
}: {
  readonly session: string
  readonly actions: ReactNode
  readonly write: boolean
  readonly onEscape: () => void
}) => (
  <div className="flex min-h-0 flex-1 flex-col overflow-hidden motion-safe:animate-fade-in">
    <SessionTile
      session={session}
      actions={actions}
      fills
      focus={write ? "composer" : null}
      onEscape={onEscape}
    />
  </div>
)
