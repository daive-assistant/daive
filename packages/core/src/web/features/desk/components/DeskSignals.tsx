import { useAtomValue } from "@effect/atom-react"
import { useEffect, useRef, useState } from "react"
import { nextStopAtom, waitingCountAtom } from "../data/desk.ts"
import { hourglassOf, redrawDelayOf } from "../model/signals.ts"
import { drawHourglass, hourglassColorsOf, ICON_SIZE } from "./hourglass.ts"

/** The icon links of the page: what the browser shows in the tab. */
const iconLinks = (): ReadonlyArray<HTMLLinkElement> => [
  ...document.head.querySelectorAll<HTMLLinkElement>("link[rel~='icon']"),
]

/** Puts `href` as the tab's icon: a new link each time, which browsers redraw more readily. */
const setIcon = (href: string, type: string | null): void => {
  for (const link of iconLinks()) link.remove()
  const link = document.createElement("link")
  link.rel = "icon"
  if (type !== null) link.type = type
  link.href = href
  document.head.append(link)
}

/** A change of the theme, so that the icon is drawn again in its colors. */
const useThemeChanges = (): number => {
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    const observer = new MutationObserver(() => setChanges((count) => count + 1))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    })
    return () => observer.disconnect()
  }, [])
  return changes
}

/**
 * The hourglass, mounted once by the shell. When something waits for me, the tab's icon is a disc
 * with the number of things that wait (`9+` beyond nine) and a ring that empties to the next stop
 * of Claude, over ten minutes; at rest, the mark the page came with. It draws again when the view
 * changes, then every 15 seconds while a stop is less than ten minutes away. It draws a number and
 * a ring: nothing from elsewhere reaches the tab.
 */
export const DeskSignals = () => {
  const count = useAtomValue(waitingCountAtom)
  const stop = useAtomValue(nextStopAtom)
  const theme = useThemeChanges()
  const [tick, setTick] = useState(0)
  // The icon the page came with, kept to put it back.
  const mark = useRef<{ readonly href: string; readonly type: string | null } | null | undefined>(
    undefined,
  )

  // The next drawing of the ring, once the view has been drawn (`tick` brings the effect back).
  useEffect(() => {
    const delay = redrawDelayOf(stop, Date.now())
    if (delay === null) return
    const timer = window.setTimeout(() => setTick((ticks) => ticks + 1), delay)
    return () => window.clearTimeout(timer)
  }, [stop, tick])

  useEffect(() => {
    if (mark.current === undefined) {
      const link = iconLinks()[0]
      mark.current = link === undefined ? null : { href: link.href, type: link.type || null }
    }
    const state = hourglassOf(count, stop, Date.now())
    if (state === null) {
      if (mark.current !== null) setIcon(mark.current.href, mark.current.type)
      return
    }
    const canvas = document.createElement("canvas")
    canvas.width = ICON_SIZE
    canvas.height = ICON_SIZE
    const context = canvas.getContext("2d")
    if (context === null) return
    drawHourglass(context, state, hourglassColorsOf(document.documentElement))
    setIcon(canvas.toDataURL("image/png"), "image/png")
  }, [count, stop, tick, theme])

  return null
}
