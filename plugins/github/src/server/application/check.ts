import type { CheckResult } from "@daive/sdk/contracts"
import type { ConnectionProbe, PluginSettings, RemoteError } from "@daive/sdk/server"
import { Clock, Effect } from "effect"
import { GitHubMessages } from "../../messages.ts"
import type { Connection } from "../adapters/github.ts"
import type { Pace } from "./pace.ts"
import type { Reader } from "./reader.ts"
import { readSettings } from "./settings.ts"

type Fact = CheckResult["facts"][number]

const DAY = 86_400_000

/** The tone of a token's expiry: past is danger, within two weeks is warn. */
export const expiryTone = (at: number, now: number): Fact["tone"] => {
  if (at <= now) return "danger"
  return at - now < 14 * DAY ? "warn" : "ok"
}

/** GitHub writes `2026-05-30 12:00:00 UTC`; `null` when that is not a date. */
export const expiryOf = (text: string | null): number | null => {
  const at = text === null ? Number.NaN : Date.parse(text.replace(/ UTC$/, "Z").replace(" ", "T"))
  return Number.isNaN(at) ? null : at
}

/**
 * Whether a classic token lets Daive only read; `null` when GitHub does not say (a fine-grained
 * one has no scopes, only permissions it does not tell).
 */
export const isReadOnly = (scopes: ReadonlyArray<string> | null): boolean | null =>
  scopes === null ? null : !scopes.some((one) => one === "repo" || one === "public_repo")

/**
 * What the check says of writing, beside the core's own words: with writes off, only a read-only
 * token is worth a word; with writes on, whether the token can post at all. `null`: the core's.
 */
export const writeSummaryOf = (input: {
  readonly user: string
  readonly readOnly: boolean | null
  readonly allowWrites: boolean
}) => {
  const { user, readOnly, allowWrites } = input
  if (!allowWrites)
    return readOnly === true ? GitHubMessages.text("check.readOnly", { user }) : null
  if (readOnly === null) return null
  return GitHubMessages.text(readOnly ? "check.readOnlyWrites" : "check.canWrite", { user })
}

/**
 * "Test connection", GitHub's part: who the token is, its scopes and its expiry when GitHub tells
 * them, and whether Daive can post. Never the token itself. The core says a missing setting, a
 * refused token and an unreachable server.
 */
export const probe =
  (reader: Reader, pace: Pace) =>
  (connection: Connection): Effect.Effect<ConnectionProbe, RemoteError, PluginSettings> =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      const { login } = yield* reader.user(connection)
      const token = yield* pace.token
      const { allowWrites } = yield* readSettings
      const user = `@${login}`
      const readOnly = isReadOnly(token.scopes)
      const summary = writeSummaryOf({ user, readOnly, allowWrites })
      const expiresAt = expiryOf(token.expiresAt)
      return {
        user,
        readOnly: readOnly === true,
        ...(summary === null ? {} : { summary }),
        facts: [
          {
            label: GitHubMessages.text("check.server"),
            value: new URL(connection.url).host,
            tone: "neutral",
          },
          { label: GitHubMessages.text("check.user"), value: user, tone: "ok" },
          ...(token.version === null
            ? []
            : [
                {
                  label: GitHubMessages.text("check.version"),
                  value: token.version,
                  tone: "neutral",
                } satisfies Fact,
              ]),
          {
            label: GitHubMessages.text("check.scopes"),
            // What GitHub does not say is a dash.
            value:
              token.scopes === null || token.scopes.length === 0 ? "-" : token.scopes.join(", "),
            tone: "neutral",
          },
          ...(expiresAt === null
            ? []
            : [
                {
                  label: GitHubMessages.text("check.expires"),
                  value: new Date(expiresAt).toISOString().slice(0, 10),
                  // The web says the day in the reader's words, not the ISO date.
                  at: expiresAt,
                  tone: expiryTone(expiresAt, now),
                } satisfies Fact,
              ]),
        ],
      }
    })
