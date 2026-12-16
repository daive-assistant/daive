/**
 * What a model reads, not the person: sentences told to Claude, such as the reason a permission
 * request was denied. In English, like the rest of what a model is told. What the person reads is
 * a `Text` of a catalog (`@daive/sdk/contracts`, `core.*`), never here.
 */
export const MODEL_TEXTS = {
  /** A permission request whose session's process was closed before anyone answered it. */
  closed: "The session's process was closed before anyone answered this permission request.",
  /** A permission request whose turn ended before anyone answered it. */
  unanswered: "The turn ended before anyone answered this permission request.",
} as const
