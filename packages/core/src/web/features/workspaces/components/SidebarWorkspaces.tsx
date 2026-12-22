import { useT } from "@daive/sdk/i18n/react"
import { DaiveLoader } from "@daive/sdk/ui"
import { Link, routeOf, usePath } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ShieldQuestionMark, TriangleAlert } from "lucide-react"
import { sessionsAtom } from "../../sessions/index.ts"
import { workspacesAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { sidebarWorkspacesOf } from "../model/workspacesModel.ts"

/**
 * The workspaces under Workspaces in the sidebar, once I unfold it: the latest active first, at
 * most eight, then "All workspaces". A spinner when a session works there, a
 * question when one waits for me (shapes, never the color alone), a warning when the folder is
 * gone. Hidden while there is none.
 */
export const SidebarWorkspaces = () => {
  const t = useT(WorkspacesWebMessages)
  const workspaces = useAtomValue(workspacesAtom)
  const sessions = useAtomValue(sessionsAtom)
  const path = routeOf(usePath())
  if (!AsyncResult.isSuccess(workspaces) || workspaces.value.length === 0) return null
  const { shown, more } = sidebarWorkspacesOf(
    workspaces.value,
    AsyncResult.isSuccess(sessions) ? sessions.value : [],
  )
  return (
    <ul className="mt-0.5 ml-[21px] flex flex-col gap-px border-l border-default pl-2">
      {shown.map(({ workspace, counts }) => {
        const to = `/workspaces/${encodeURIComponent(workspace.id)}`
        const current = path === to || path.startsWith(`${to}/`)
        return (
          <li key={workspace.id}>
            <Link
              to={to}
              aria-current={current ? "page" : undefined}
              className={`flex h-7 items-center gap-2 rounded-md px-2 text-small transition-colors ${
                current
                  ? "bg-raised font-medium text-primary shadow-xs ring-1 ring-default dark:bg-hover"
                  : "text-secondary hover:bg-default/60 hover:text-primary"
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
              {workspace.available ? null : (
                <TriangleAlert aria-label={t("unavailable")} className="size-3 text-waiting" />
              )}
              {/* Told by its shape as by its color, as a session's status is: a question, a spinner. */}
              {counts.waiting > 0 ? (
                <ShieldQuestionMark
                  role="img"
                  aria-label={t("waiting", { count: counts.waiting })}
                  className="size-3 shrink-0 text-waiting-dot"
                />
              ) : counts.working > 0 ? (
                <DaiveLoader
                  role="img"
                  aria-label={t("working", { count: counts.working })}
                  className="size-3 shrink-0 animate-rock text-working-dot motion-reduce:animate-none"
                />
              ) : null}
            </Link>
          </li>
        )
      })}
      {more ? (
        <li>
          <Link
            to="/workspaces"
            className="flex h-7 items-center rounded-md px-2 text-small text-tertiary hover:bg-default/60 hover:text-secondary"
          >
            {t("allWorkspaces")}
          </Link>
        </li>
      ) : null}
    </ul>
  )
}
