/**
 * How much of the end of `text` stays whole: its last `segments` path segments, at most `max`
 * characters; `keepEnd` characters when given.
 */
export const tailOf = (
  text: string,
  keepEnd: number | undefined,
  segments = 1,
  max = segments > 1 ? 48 : 28,
): number => {
  if (keepEnd !== undefined) return Math.min(keepEnd, text.length)
  let at = text.length - 1
  for (let left = segments; left > 0 && at > 0; left--) {
    const slash = text.lastIndexOf("/", at - 1)
    if (slash <= 0) {
      at = 0
      break
    }
    at = slash
  }
  return Math.min(text.length - at, max, text.length)
}

/** The ellipsis that stands for what is cut. */
const CUT = "…"

/**
 * `text` as it fits (`fits`): whole when it does; else its start, "…" and its last `tail`
 * characters, keeping as much of the start as fits; else "…" and as much of the end as fits.
 */
export const middleCut = (text: string, tail: number, fits: (shown: string) => boolean): string => {
  if (fits(text)) return text
  const end = text.slice(text.length - tail)
  const head = text.slice(0, text.length - tail)
  if (fits(`${CUT}${end}`)) {
    let low = 0
    let high = head.length
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (fits(`${head.slice(0, middle)}${CUT}${end}`)) low = middle
      else high = middle - 1
    }
    return `${head.slice(0, low)}${CUT}${end}`
  }
  let low = 0
  let high = end.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (fits(`${CUT}${end.slice(end.length - middle)}`)) low = middle
    else high = middle - 1
  }
  return `${CUT}${end.slice(end.length - low)}`
}
