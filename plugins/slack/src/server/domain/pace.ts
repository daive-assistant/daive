/**
 * Slack takes about 50 requests a minute of each method, by person and app: when the next one may
 * leave (pure). A little under, since what I do elsewhere with the app counts too.
 */

const MINUTE = 60_000

/** The requests of one method in any minute, at most. */
export const PER_MINUTE = 45

/**
 * When a request may leave, `now` or later, and the requests to remember with it: `sent`, when the
 * last ones left or will, the oldest first.
 */
export const turnOf = (
  sent: ReadonlyArray<number>,
  now: number,
): { readonly at: number; readonly sent: ReadonlyArray<number> } => {
  const recent = sent.filter((one) => one > now - MINUTE)
  const before = recent.at(-PER_MINUTE)
  const at = before === undefined ? now : Math.max(now, before + MINUTE)
  return { at, sent: [...recent, at] }
}
