import { devtools } from "virtual:daive/plugins"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { lazy, Suspense } from "react"
import { appInfoAtom } from "../shell/appInfo.ts"
import { themeAtom } from "../theme/theme.ts"

/** The sandbox's Devtools, in a chunk of their own: an interface built without them has none. */
const Devtools = devtools === null ? null : lazy(devtools)

/**
 * The Devtools of the sandbox (`@daive/sandbox/web`), outside `<main>`: only in an interface built
 * with them, and only when the server says it is a sandbox. Nothing otherwise.
 */
export const DevtoolsMount = () => {
  const info = useAtomValue(appInfoAtom)
  const theme = useAtomValue(themeAtom)
  if (Devtools === null) return null
  if (!AsyncResult.isSuccess(info) || info.value.mode !== "sandbox") return null
  return (
    <Suspense fallback={null}>
      <Devtools theme={theme} />
    </Suspense>
  )
}
