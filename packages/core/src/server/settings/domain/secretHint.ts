/** Below this length, no character of a secret is shown. */
export const HINT_MIN_LENGTH = 16

/**
 * The "ends with 4f2a" hint of a secret: its last 4 characters when it is 16
 * characters or more, `null` otherwise, so that a short secret is never half shown.
 */
export const secretHint = (value: string): string | null =>
  value.length >= HINT_MIN_LENGTH ? value.slice(-4) : null
