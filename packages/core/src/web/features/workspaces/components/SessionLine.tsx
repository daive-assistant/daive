import type { Session } from "@daive/sdk/contracts"
import { RelativeTime } from "@daive/sdk/ui"
import { Link } from "@daive/sdk/web"
import { ChevronRight, GitBranch } from "lucide-react"
import { SessionStatus } from "../../sessions/index.ts"
import { whereInOf } from "../model/workspacesModel.ts"

/**
 * A session of a workspace, in a row: its state as an icon, its title, then what launched it, its
 * worktree's branch and its folder under the workspace; when, and the way in.
 */
export const SessionLine = ({
  session,
  base,
}: {
  readonly session: Session
  /** The folder its own folder is shown relative to. */
  readonly base: string
}) => {
  const where = whereInOf(session.cwd, base)
  const meta = [
    session.origin?.label === undefined ? null : (
      <span key="origin" className="truncate">
        {session.origin.label}
      </span>
    ),
    session.worktree === null ? null : (
      <span key="branch" className="inline-flex min-w-0 items-center gap-1">
        <GitBranch aria-hidden className="size-3 shrink-0" />
        <span className="truncate font-mono text-mono-sm">{session.worktree.branch}</span>
      </span>
    ),
    where === null || session.worktree !== null ? null : (
      <span key="where" className="truncate font-mono text-mono-sm">
        {where}
      </span>
    ),
  ].filter((part) => part !== null)
  return (
    <li>
      <Link
        to={`/sessions/${session.id}`}
        className="group/line flex items-center gap-3 px-4 py-3 transition-colors hover:bg-hover/60 focus-visible:bg-hover focus-visible:outline-hidden"
      >
        <SessionStatus session={session} iconOnly />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-body font-medium text-primary">{session.title}</span>
          {meta.length === 0 ? null : (
            <span className="flex min-w-0 items-center gap-1.5 text-small text-secondary">
              {meta.flatMap((part, index) =>
                index === 0
                  ? [part]
                  : [
                      <span key={`dot-${index}`} aria-hidden className="text-tertiary">
                        ·
                      </span>,
                      part,
                    ],
              )}
            </span>
          )}
        </span>
        <span className="shrink-0 text-small text-tertiary">
          <RelativeTime at={session.updatedAt} />
        </span>
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-tertiary transition-transform group-hover/line:translate-x-0.5"
        />
      </Link>
    </li>
  )
}
