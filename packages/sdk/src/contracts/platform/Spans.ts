/**
 * The spans and attributes others read by name: what ties a trace to a session, a tool or the page
 * an action was done on.
 */
export const SPAN_NAMES = {
  /** A call of a Daive tool by a session: attributes `session.id`, `tool.name`. */
  toolCall: "sessions.Sessions.tool",
} as const

export const SPAN_ATTRIBUTES = {
  session: "session.id",
  tool: "tool.name",
  /** On an action span of the browser: the route it was done on, without its query. */
  route: "action.route",
} as const
