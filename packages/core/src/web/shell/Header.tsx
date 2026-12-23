import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { QueuePill } from "../features/runs/index.ts"
import {
  ActiveSessionsMenu,
  AutomaticWorkHeld,
  QuotaMenu,
  QuotaPill,
  useQuotaReached,
} from "../features/sessions/index.ts"
import { ModeSwitch } from "../features/spaces/index.ts"
import { appInfoAtom } from "./appInfo.ts"

/**
 * The bar above the page, on the canvas, aligned right: what is up next in the queue, my active
 * sessions, the hold of automatic work, my Claude quotas (the trigger of the menu of Claude's
 * limit), then the name of the project this Daive runs, and the switch to the Focus mode.
 */
export const Header = () => {
  const info = useAtomValue(appInfoAtom)
  const reached = useQuotaReached()
  return (
    <header className="@container flex h-9 shrink-0 items-center justify-end gap-3 px-2 empty:hidden @md:gap-5">
      <QueuePill />
      <ActiveSessionsMenu />
      <AutomaticWorkHeld />
      {reached === null ? <QuotaMenu /> : <QuotaPill reached={reached} />}
      {AsyncResult.isSuccess(info) ? (
        <span className="truncate text-small text-secondary" title={info.value.project.root}>
          {info.value.project.name}
        </span>
      ) : null}
      <ModeSwitch />
    </header>
  )
}
