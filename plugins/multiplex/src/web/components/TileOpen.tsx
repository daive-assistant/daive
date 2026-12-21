import { SessionTile } from "@daive/sdk/web"
import type { ReactNode } from "react"

/**
 * A tile I opened: the session's whole conversation and its field (`Host.SessionTile`), filling
 * the tile, read as its page is (opened by my hand). Only a tile I open is a conversation.
 */
export const TileOpen = ({
  session,
  actions,
}: {
  readonly session: string
  readonly actions: ReactNode
}) => (
  <div className="flex min-h-0 flex-1 flex-col overflow-hidden motion-safe:animate-fade-in">
    <SessionTile session={session} actions={actions} fills />
  </div>
)
