import { serverNow } from "@daive/sdk/ui"
import { useEffect, useState } from "react"

/** The current time (the server's), every second while `ticking`, for durations under way. */
export const useNow = (ticking: boolean): number => {
  const [now, setNow] = useState(serverNow)
  useEffect(() => {
    if (!ticking) return
    setNow(serverNow())
    const timer = setInterval(() => setNow(serverNow()), 1000)
    return () => clearInterval(timer)
  }, [ticking])
  return now
}
