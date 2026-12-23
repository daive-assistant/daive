/**
 * Slack takes about 50 requests a minute of each method, by person and app: when the next one may
 * leave (pure). A little under, since what I do elsewhere with the app counts too, and less still for
 * what Daive reads by itself: what I ask for, or Claude, has turns left, and does not wait behind it.
 */

const MINUTE = 60_000

/** The requests of one method in any minute, at most. */
export const PER_MINUTE = 45

/** Those of them Daive may send by itself, at most. */
export const BACKGROUND_PER_MINUTE = 30

/**
 * When a request may leave, `now` or later, with `most` in any minute: `sent`, when the last ones
 * left, the oldest first. One that waits reserves nothing: it asks again by then. `sent` with it is
 * what to remember once it leaves.
 */
export const turnOf = (
  sent: ReadonlyArray<number>,
  now: number,
  most: number = PER_MINUTE,
): { readonly at: number; readonly sent: ReadonlyArray<number> } => {
  const recent = sent.filter((one) => one > now - MINUTE)
  const before = recent.at(-most)
  const at = before === undefined ? now : Math.max(now, before + MINUTE)
  return { at, sent: [...recent, at] }
}
