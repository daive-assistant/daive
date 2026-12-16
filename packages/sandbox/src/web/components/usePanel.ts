import { useCallback, useEffect, useState } from "react"
import { formatPanel, PANEL_KEY, type PanelState, parsePanel } from "../model/panel.ts"

const read = (): PanelState => {
  try {
    return parsePanel(localStorage.getItem(PANEL_KEY))
  } catch {
    return parsePanel(null)
  }
}

/** The panel's state, remembered in this browser (`daive.devtools`). */
export const usePanel = (): readonly [PanelState, (change: Partial<PanelState>) => void] => {
  const [state, setState] = useState(read)
  useEffect(() => {
    try {
      localStorage.setItem(PANEL_KEY, formatPanel(state))
    } catch {
      // A browser that refuses storage still shows the panel until the next load.
    }
  }, [state])
  const change = useCallback(
    (next: Partial<PanelState>) => setState((previous) => ({ ...previous, ...next })),
    [],
  )
  return [state, change]
}
