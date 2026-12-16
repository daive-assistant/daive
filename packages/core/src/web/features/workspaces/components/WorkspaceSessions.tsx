import type { Session } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Card,
  EmptyState,
  SearchField,
  Section,
  SkeletonRow,
} from "@daive/sdk/ui"
import { loadableOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { MessagesSquare } from "lucide-react"
import { type ReactNode, useState } from "react"
import { sessionsAtom } from "../../sessions/index.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { SESSIONS_PAGE, sessionsPageOf } from "../model/workspacesModel.ts"
import { SessionLine } from "./SessionLine.tsx"

/**
 * The Sessions section of a workspace or worktree page: searched by title (`/`), the latest
 * first, 10 at a time with "Show more".
 */
export const WorkspaceSessions = ({
  title,
  where,
  base,
  empty,
  emptyAction,
}: {
  readonly title: string
  readonly where: (session: Session) => boolean
  /** The folder the session folders are shown relative to. */
  readonly base: string
  readonly empty: string
  readonly emptyAction?: ReactNode
}) => {
  const t = useT(WorkspacesWebMessages)
  const sessions = useAtomValue(sessionsAtom)
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(SESSIONS_PAGE)
  const loadable = loadableOf(sessions)
  const page =
    loadable._tag === "Ready" ? sessionsPageOf(loadable.value, where, query, limit) : null
  return (
    <Section
      title={title}
      count={page?.total}
      actions={
        page === null || page.total === 0 ? null : (
          <SearchField
            value={query}
            onChange={(next) => {
              setQuery(next)
              setLimit(SESSIONS_PAGE)
            }}
            placeholder={t("search")}
            aria-label={t("searchSessions")}
            pageSearch
            size="sm"
            className="w-56"
          />
        )
      }
    >
      <AsyncContent
        state={loadable}
        skeleton={<SkeletonRow />}
        errorTitle={t("sessionsFailed")}
        isEmpty={() => page?.total === 0}
        empty={
          <EmptyState icon={MessagesSquare} size="inline" title={empty} primary={emptyAction} />
        }
      >
        {() =>
          page === null ? null : page.matching === 0 ? (
            <p className="px-1 text-small text-secondary">
              {t("noMatch", { query: query.trim() })}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <Card padding="none" className="overflow-hidden">
                <ul aria-label={title} className="flex flex-col divide-y divide-subtle">
                  {page.shown.map((session) => (
                    <SessionLine key={session.id} session={session} base={base} />
                  ))}
                </ul>
              </Card>
              {page.shown.length < page.matching ? (
                <div className="flex items-center gap-3">
                  <Button size="sm" variant="ghost" onClick={() => setLimit(limit + SESSIONS_PAGE)}>
                    {t("showMore")}
                  </Button>
                  <span className="text-caption text-tertiary">
                    {t("shownOf", { shown: page.shown.length, total: page.matching })}
                  </span>
                </div>
              ) : null}
            </div>
          )
        }
      </AsyncContent>
    </Section>
  )
}
