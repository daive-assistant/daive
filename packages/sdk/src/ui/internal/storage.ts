/**
 * Small interface state kept between visits (a fold, a pane's width), under keys `daive.*`. Reads
 * and writes never throw: a browser that refuses storage keeps the state for the page only.
 */
export const readStored = (key: string): string | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key)
  } catch {
    return null
  }
}

export const writeStored = (key: string, value: string): void => {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value)
  } catch {
    // Storage full or refused: the state lives for this page only.
  }
}
