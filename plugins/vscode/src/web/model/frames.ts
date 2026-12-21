/**
 * Which frames of VS Code the page keeps mounted. A frame lives above the pages and is never
 * moved (moving it would load it again): its place on the page (the side, the full screen) says
 * where it shows. Pure.
 */

/** How long a frame whose place left the page is kept, hidden, ready to show again. */
export const KEPT_AWAY_MS = 5 * 60_000

/** How long the document may stay hidden before every frame goes: their connections close. */
export const HIDDEN_AT_MOST_MS = 10 * 60_000

/** A folder with a frame: its place on the page now (`leftAt` null), or since when it has none. */
export interface FramePlace {
  readonly folder: string
  readonly leftAt: number | null
}

/**
 * The folders whose frame stays mounted at `now`: none once the document has been hidden for 10
 * minutes (`hiddenSince`); else each one with a place on the page, and **one** other, the one
 * left last, for 5 minutes.
 */
export const framesKept = (
  now: number,
  places: ReadonlyArray<FramePlace>,
  hiddenSince: number | null,
): ReadonlyArray<string> => {
  if (hiddenSince !== null && now - hiddenSince >= HIDDEN_AT_MOST_MS) return []
  const seen = places.filter((place) => place.leftAt === null).map((place) => place.folder)
  const other = places
    .filter(
      (place): place is FramePlace & { readonly leftAt: number } =>
        place.leftAt !== null && now - place.leftAt < KEPT_AWAY_MS,
    )
    .toSorted((a, b) => b.leftAt - a.leftAt)[0]
  return other === undefined ? seen : [...seen, other.folder]
}

/** When `framesKept` may give another answer, after `now`: the next deadline, `null` for none. */
export const nextChangeOf = (
  now: number,
  places: ReadonlyArray<FramePlace>,
  hiddenSince: number | null,
): number | null => {
  const deadlines = [
    ...(hiddenSince === null ? [] : [hiddenSince + HIDDEN_AT_MOST_MS]),
    ...places.flatMap((place) => (place.leftAt === null ? [] : [place.leftAt + KEPT_AWAY_MS])),
  ].filter((at) => at > now)
  return deadlines.length === 0 ? null : Math.min(...deadlines)
}

/** A rectangle on the screen, in pixels. */
export interface Box {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly height: number
}

/**
 * The `clip-path` that keeps of `box` what `clip` shows (the ancestor that crops it), with that
 * ancestor's corners; `none` when nothing is cropped and there are no corners.
 */
export const clipPathOf = (box: Box, clip: Box | null, radius: string): string => {
  if (clip === null) return radius === "" || radius === "0px" ? "none" : `inset(0 round ${radius})`
  const top = Math.max(0, clip.top - box.top)
  const left = Math.max(0, clip.left - box.left)
  const right = Math.max(0, box.left + box.width - (clip.left + clip.width))
  const bottom = Math.max(0, box.top + box.height - (clip.top + clip.height))
  const corners = radius === "" || radius === "0px" ? "" : ` round ${radius}`
  return `inset(${top}px ${right}px ${bottom}px ${left}px${corners})`
}
