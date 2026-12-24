import { useState } from "react"
import { type DevtoolsTab, parseTab, TAB_KEY } from "../model/panel.ts"

const read = (): DevtoolsTab => {
  try {
    return parseTab(localStorage.getItem(TAB_KEY))
  } catch {
    return parseTab(null)
  }
}

/** The tab shown, remembered in this browser (`daive.devtools`). */
export const useShownTab = (): readonly [DevtoolsTab, (tab: DevtoolsTab) => void] => {
  const [tab, setTab] = useState(read)
  const show = (next: DevtoolsTab) => {
    setTab(next)
    try {
      localStorage.setItem(TAB_KEY, next)
    } catch {
      // A browser that refuses storage still shows it until the next load.
    }
  }
  return [tab, show]
}
