import type { CheckResult } from "@daive/sdk/contracts"
import type { ConnectionProbe, PluginSettings, RemoteError } from "@daive/sdk/server"
import { Clock, Effect } from "effect"
import { GitLabMessages } from "../../messages.ts"
import type { Connection } from "../adapters/rest.ts"
import type { Reader } from "./reader.ts"
import { readSettings } from "./settings.ts"

type Fact = CheckResult["facts"][number]

const DAY = 86_400_000

/** The tone of a token's expiry: past is danger, within two weeks is warn. */
export const expiryTone = (expiresAt: string | null, now: number): Fact["tone"] => {
  if (expiresAt === null) return "ok"
  const at = Date.parse(expiresAt)
  if (Number.isNaN(at)) return "neutral"
  if (at <= now) return "danger"
  return at - now < 14 * DAY ? "warn" : "ok"
}

/** Whether a token's scopes let Daive only read (no `api`); `null` when GitLab does not say. */
export const isReadOnly = (scopes: ReadonlyArray<string> | null): boolean | null =>
  scopes === null ? null : !scopes.includes("api")

/**
 * What the check says of writing, beside the core's own words: with writes off, only a read-only
 * token is worth a word; with writes on, whether the token can post at all. `null`: the core's.
 */
export const writeSummaryOf = (input: {
  readonly user: string
  readonly readOnly: boolean | null
  readonly allowWrites: boolean
}) => {
  if (!input.allowWrites) {
    return input.readOnly === true
      ? GitLabMessages.text("check.readOnly", { user: input.user })
      : null
  }
  return input.readOnly === true
    ? GitLabMessages.text("check.readOnlyWrites", { user: input.user })
    : input.readOnly === false
      ? GitLabMessages.text("check.canWrite", { user: input.user })
      : null
}

/**
 * "Test connection", GitLab's part: who the token is, the instance's version, the token's scopes
 * and expiry, and whether Daive can only read, or, with writes on, whether it can post. Never the
 * token itself. The core says a missing setting, a refused token and an unreachable instance.
 */
export const probe =
  (reader: Reader) =>
  (connection: Connection): Effect.Effect<ConnectionProbe, RemoteError, PluginSettings> =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const user = yield* reader.user(connection)
      const [version, token] = yield* Effect.all(
        [
          reader.version(connection).pipe(Effect.orElseSucceed(() => null)),
          reader.token(connection).pipe(Effect.orElseSucceed(() => null)),
        ],
        { concurrency: 2 },
      )
      // A fact's value is shown as it is: what GitLab does not say is a dash.
      const unknown = "-"
      const scopes = token?.scopes ?? null
      const readOnly = isReadOnly(scopes)
      const expiresAt = token?.expires_at ?? null
      const { allowWrites } = yield* readSettings
      const summary = writeSummaryOf({ user: `@${user.username}`, readOnly, allowWrites })
      return {
        user: `@${user.username}`,
        readOnly: readOnly === true,
        ...(summary === null ? {} : { summary }),
        facts: [
          {
            label: GitLabMessages.text("check.instance"),
            value: new URL(connection.url).host,
            tone: "neutral",
          },
          { label: GitLabMessages.text("check.user"), value: `@${user.username}`, tone: "ok" },
          {
            label: GitLabMessages.text("check.version"),
            value: version ?? unknown,
            tone: "neutral",
          },
          {
            label: GitLabMessages.text("check.scopes"),
            value: scopes === null ? unknown : scopes.join(", "),
            tone: "neutral",
          },
          {
            label: GitLabMessages.text("check.expires"),
            value: token === null ? unknown : (expiresAt?.slice(0, 10) ?? "∞"),
            // The web says the day in the reader's words, not the ISO date.
            ...(token === null || expiresAt === null || Number.isNaN(Date.parse(expiresAt))
              ? {}
              : { at: Date.parse(expiresAt) }),
            tone: token === null ? "neutral" : expiryTone(expiresAt, now),
          },
        ],
      }
    })
