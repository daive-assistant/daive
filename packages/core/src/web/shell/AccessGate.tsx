import { useT } from "@daive/sdk/i18n/react"
import { Button, EmptyState, Spinner } from "@daive/sdk/ui"
import { type AccessState, checkAccess, connectionLostAtom, onAccessChange } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { KeyRound } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { ShellMessages } from "../messages.ts"

/** How often the page asks again while the connection is lost: a new run refuses its token. */
const RECHECK_MS = 5000

/**
 * The app, once the server let this page's access token in (`checkAccess`): the server answers
 * no RPC without the token of its run, which only the link its command printed carries. Without
 * it, or with the token of an earlier run, the page says to open that link, and asks again once
 * it is opened, in another tab or in this one (`onAccessChange`), whose page then starts again on
 * the home route. While the connection is lost it asks again, as the server that comes back may be
 * a new run: refused then, the page starts again too, locked. Its sockets outlive the app it no
 * longer shows (their atoms are kept alive), and would knock at the new run every few seconds. A
 * server that does not answer is no refusal: the app shows, and its banner tells the connection.
 */
export const AccessGate = ({ children }: { readonly children: ReactNode }) => {
  const t = useT(ShellMessages)
  const [state, setState] = useState<AccessState | "checking">("checking")
  /** What the page shows, once it asked: the app, or that it is locked. */
  const shown = useRef<"app" | "locked" | null>(null)
  const lost = useAtomValue(connectionLostAtom)

  const check = useCallback(async () => {
    const answer = await checkAccess()
    if (shown.current === "locked" && answer === "granted") return window.location.reload()
    if (shown.current === "app" && answer === "refused") return window.location.reload()
    shown.current = answer === "refused" ? "locked" : "app"
    setState(answer)
  }, [])

  useEffect(() => {
    void check()
    return onAccessChange(() => void check())
  }, [check])

  useEffect(() => {
    if (!lost) return
    const timer = setInterval(() => void check(), RECHECK_MS)
    return () => clearInterval(timer)
  }, [lost, check])

  if (state === "checking") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas">
        <Spinner size={20} label={t("accessChecking")} />
      </main>
    )
  }
  if (state === "refused") {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center p-6">
        <EmptyState
          size="hero"
          titleAs="h1"
          icon={KeyRound}
          title={t("lockedTitle")}
          description={t("lockedHelp")}
          primary={
            <Button variant="primary" onClick={() => void check()}>
              {t("lockedCheckAgain")}
            </Button>
          }
        />
      </main>
    )
  }
  return children
}
