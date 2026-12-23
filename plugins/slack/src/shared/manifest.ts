/**
 * The Slack app a person creates for themself, as the boxes of the page say it: its scopes, all of
 * the user (there is no bot), and the messages Slack sends live. Never `search`, `files` nor
 * `admin`.
 */

/** What the boxes say. The public channels I am in are always read. */
export interface ManifestBoxes {
  /** The private channels I am in. */
  readonly private: boolean
  /** My direct messages: I see them, Claude never does. */
  readonly direct: boolean
  /** Post replies as me. */
  readonly post: boolean
}

/** The boxes as the page first shows them. */
export const DEFAULT_BOXES: ManifestBoxes = { private: true, direct: false, post: false }

/** The conversations of Slack, by the name their scopes and their events carry. */
const PUBLIC = "channels"
const PRIVATE = "groups"
const DIRECT = ["im", "mpim"] as const

const readScopesOf = (family: string) => [`${family}:read`, `${family}:history`]

const familiesOf = (boxes: ManifestBoxes): ReadonlyArray<string> => [
  PUBLIC,
  ...(boxes.private ? [PRIVATE] : []),
  ...(boxes.direct ? DIRECT : []),
]

/** The user scopes the boxes ask for. */
export const scopesOf = (boxes: ManifestBoxes): ReadonlyArray<string> => [
  ...familiesOf(boxes).flatMap(readScopesOf),
  "users:read",
  ...(boxes.post ? ["chat:write"] : []),
]

/** The manifest of the app: what Slack's “From a manifest” takes. */
export const manifestOf = (boxes: ManifestBoxes) => ({
  display_information: {
    name: "Daive",
    description: "Reads the channels I am in, for me only, on my own machine.",
  },
  oauth_config: { scopes: { user: scopesOf(boxes) } },
  settings: {
    event_subscriptions: { user_events: familiesOf(boxes).map((family) => `message.${family}`) },
    org_deploy_enabled: false,
    socket_mode_enabled: true,
    token_rotation_enabled: false,
  },
})
export type SlackManifest = ReturnType<typeof manifestOf>

/** Slack's page that creates an app, `manifest` filled in. */
export const createUrlOf = (manifest: SlackManifest): string =>
  `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(manifest))}`

/** The boxes an app was made with, by what its token may do; the first ones while nobody knows. */
export const boxesOf = (scopes: ReadonlyArray<string>): ManifestBoxes => {
  if (scopes.length === 0) return DEFAULT_BOXES
  const has = (family: string) => readScopesOf(family).some((scope) => scopes.includes(scope))
  return {
    private: has(PRIVATE),
    direct: DIRECT.some(has),
    post: scopes.includes("chat:write"),
  }
}

/**
 * The scopes missing from `granted`: those every app needs, the other half of what it has one half
 * of (reading a private channel's name without its messages), and posting when I allowed it. None
 * while nobody knows what was granted.
 */
export const missingScopesOf = (
  granted: ReadonlyArray<string>,
  options: { readonly post: boolean },
): ReadonlyArray<string> => {
  if (granted.length === 0) return []
  const boxes = boxesOf(granted)
  return scopesOf({ ...boxes, post: options.post }).filter((scope) => !granted.includes(scope))
}
