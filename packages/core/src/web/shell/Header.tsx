import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { appInfoAtom } from "./appInfo.ts"

/**
 * The bar above the page, on the canvas, aligned right: the core's widgets of the header, once
 * their features are mounted here (my active sessions, my Claude quotas), then the name of the
 * project this Daive runs. Nothing shows while there is none of them.
 */
export const Header = () => {
  const info = useAtomValue(appInfoAtom)
  return (
    <header className="@container flex h-9 shrink-0 items-center justify-end gap-3 px-2 empty:hidden @md:gap-5">
      {AsyncResult.isSuccess(info) ? (
        <span className="truncate text-small text-secondary" title={info.value.project.root}>
          {info.value.project.name}
        </span>
      ) : null}
    </header>
  )
}
