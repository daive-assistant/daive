/**
 * What Slack's `error` says, as a reason: Slack answers 200 with `ok: false`, which an HTTP status
 * does not tell. The code only, never a message.
 */

/** The reasons of `RemoteError` a code may give. */
export type ErrorReason = "limited" | "refused" | "forbidden" | "missing" | "unreachable" | "failed"

const REASONS: Readonly<Record<string, ErrorReason>> = {
  // The token itself: revoked, expired, of an account that is closed, or not one.
  account_inactive: "refused",
  invalid_auth: "refused",
  not_authed: "refused",
  token_expired: "refused",
  token_revoked: "refused",
  // A token that works, for something it may not do.
  access_denied: "forbidden",
  ekm_access_denied: "forbidden",
  enterprise_is_restricted: "forbidden",
  missing_scope: "forbidden",
  no_permission: "forbidden",
  not_allowed_token_type: "forbidden",
  org_login_required: "forbidden",
  restricted_action: "forbidden",
  team_access_not_granted: "forbidden",
  // Slack does not tell “does not exist” from “cannot see it”.
  channel_not_found: "missing",
  message_not_found: "missing",
  not_in_channel: "missing",
  thread_not_found: "missing",
  user_not_found: "missing",
  user_not_visible: "missing",
  users_not_found: "missing",
  // Slack writes it both ways.
  rate_limited: "limited",
  ratelimited: "limited",
  // Slack's own trouble, said with a 200: a read is tried again.
  fatal_error: "unreachable",
  internal_error: "unreachable",
  request_timeout: "unreachable",
  service_unavailable: "unreachable",
}

/** The reason of Slack's error code; one it does not know is a failure. */
export const reasonOfError = (code: string): ErrorReason =>
  Object.hasOwn(REASONS, code) ? (REASONS[code] ?? "failed") : "failed"

/** The code Slack gives a call the token's scopes do not allow. */
export const MISSING_SCOPE = "missing_scope"

/** `error` as an error may carry it: a code, or `null` for anything that is not one. */
export const codeOf = (error: string | undefined): string | null =>
  error !== undefined && /^[a-z][a-z0-9_]{0,63}$/.test(error) ? error : null
