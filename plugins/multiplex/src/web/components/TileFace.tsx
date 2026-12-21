import { plainLine, type Session } from "@daive/sdk/contracts"
import { useText } from "@daive/sdk/i18n/react"
import { SessionClash } from "@daive/sdk/web"
import type { WallTile } from "../model/sessionTiles.ts"

/** How much of a line from Claude a tile shows. */
const LINE_MAX = 200

/** What a session did last, as one plain line: its tool and what it acted on. */
const lastActionOf = (session: Session): string | null =>
  session.lastTool === null
    ? null
    : plainLine(
        session.lastTool.target === null
          ? session.lastTool.tool
          : `${session.lastTool.tool}  ${session.lastTool.target}`,
        LINE_MAX,
      )

/**
 * A tile at rest, the summary and the live one in one component: the density is the tile's height
 * (`@container`), never a state. Under 88 px: its title and where it works; from 88 px, what it did
 * last; from 120 px, Claude's last words or why it waits, and a clash with another worktree. Text
 * from outside goes through `plainLine`.
 */
export const TileFace = ({
  tile,
  session,
}: {
  readonly tile: WallTile
  readonly session: Session | null
}) => {
  const text = useText()
  const action = session === null ? null : lastActionOf(session)
  const words =
    session?.lastWords === null || session === null ? null : plainLine(session.lastWords, LINE_MAX)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden px-3 pb-2">
      <p className="truncate text-small font-medium text-primary">{text(tile.title)}</p>
      {tile.detail === null ? null : (
        <p className="truncate text-caption text-tertiary">{text(tile.detail)}</p>
      )}
      {action === null ? null : (
        <p className="hidden truncate font-mono text-caption text-secondary [@container(min-height:88px)]:block">
          {action}
        </p>
      )}
      {tile.why === null ? null : (
        <p className="hidden text-caption text-secondary [@container(min-height:120px)]:block">
          {text(tile.why)}
        </p>
      )}
      {words === null ? null : (
        <p className="hidden line-clamp-3 text-caption text-secondary [@container(min-height:120px)]:block">
          “{words}”
        </p>
      )}
      {session === null ? null : (
        <div className="hidden pt-1 [@container(min-height:120px)]:block">
          <SessionClash session={session.id} compact />
        </div>
      )}
    </div>
  )
}
