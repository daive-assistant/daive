import { devtools } from "virtual:daive/plugins"
import type { DevtoolsHost } from "@daive/sdk/contracts"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { lazy, Suspense } from "react"
import { appInfoAtom } from "../shell/appInfo.ts"
import { themeAtom } from "../theme/theme.ts"

/** The sandbox's Devtools, in a chunk of their own: an interface built without them has none. */
const Devtools = devtools === null ? null : lazy(devtools)

/** Whether there are Devtools: the interface is built with them, and the server is a sandbox. */
export const useHasDevtools = (): boolean => {
  const info = useAtomValue(appInfoAtom)
  return Devtools !== null && AsyncResult.isSuccess(info) && info.value.mode === "sandbox"
}

/**
 * A part of the Devtools of the sandbox (`@daive/sandbox/web`), outside `<main>`: their button or
 * their panel. Nothing where there are none.
 */
export const DevtoolsMount = (host: Omit<DevtoolsHost, "theme">) => {
  const has = useHasDevtools()
  const theme = useAtomValue(themeAtom)
  if (Devtools === null || !has) return null
  return (
    <Suspense fallback={null}>
      <Devtools {...host} theme={theme} />
    </Suspense>
  )
}
