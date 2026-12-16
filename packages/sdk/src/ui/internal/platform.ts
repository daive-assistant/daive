/** Whether the keyboard has a Command key: `Mod` is ⌘ there and Ctrl elsewhere. */
export const isMac = (): boolean =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform ?? "")
