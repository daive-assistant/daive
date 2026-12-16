import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Banner } from "@daive/sdk/ui"
import { connectionLostAtom } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { CircleCheck, WifiOff } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { ShellMessages } from "../messages.ts"
import { RECONNECTED_MS } from "./connection.ts"
import { useConnection } from "./useConnection.ts"

/**
 * "The connection to the server is lost. Reconnecting." while the server's heartbeat is missing,
 * with the time of the last beat, then "Reconnected" for a moment. What the pages show stays on
 * screen meanwhile. It tells the features and the plugins too (`connectionLostAtom`).
 */
export const ReconnectBanner = () => {
  const t = useT(ShellMessages)
  const f = useFormatters()
  const { lost, lastBeat } = useConnection()
  const [back, setBack] = useState(false)
  const wasLost = useRef(false)
  const setLost = useAtomSet(connectionLostAtom)
  useEffect(() => setLost(lost), [lost, setLost])
  useEffect(() => {
    if (lost) {
      wasLost.current = true
      setBack(false)
      return
    }
    if (!wasLost.current) return
    wasLost.current = false
    setBack(true)
    const timer = setTimeout(() => setBack(false), RECONNECTED_MS)
    return () => clearTimeout(timer)
  }, [lost])
  return (
    <div role="status" aria-live="polite">
      {lost ? (
        <Banner tone="waiting" icon={WifiOff} variant="page">
          {lastBeat === null
            ? t("connectionLost")
            : t("connectionLostSince", { time: f.time(lastBeat) })}
        </Banner>
      ) : back ? (
        <Banner tone="success" icon={CircleCheck} variant="page">
          {t("reconnected")}
        </Banner>
      ) : null}
    </div>
  )
}
