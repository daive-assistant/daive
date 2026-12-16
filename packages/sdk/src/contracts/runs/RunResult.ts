import { Schema } from "effect"

/** The longest summary Claude may declare. */
export const RESULT_SUMMARY_AT_MOST = 1000
/** The longest URL Claude may declare. */
export const RESULT_URL_AT_MOST = 2000

const WEB_URL = /^https?:\/\/\S+$/i

/** Whether `url` is one a declared result may hold: a web address (`http`, `https`), bounded. */
export const isResultUrl = (url: string): boolean =>
  url.length <= RESULT_URL_AT_MOST && WEB_URL.test(url)

/**
 * What Claude declared of its answer: shown as such ("declared by Claude, not checked"). The core
 * never acts on it, except that `blocked` is followed by a `Reply` wait.
 */
export const RunResult = Schema.Struct({
  verdict: Schema.Literals(["ok", "blocked", "failed"]),
  summary: Schema.String.check(Schema.isMaxLength(RESULT_SUMMARY_AT_MOST)),
  /** A web address only (`http`, `https`). */
  url: Schema.NullOr(
    Schema.String.check(Schema.isPattern(WEB_URL)).check(Schema.isMaxLength(RESULT_URL_AT_MOST)),
  ),
})
export type RunResult = typeof RunResult.Type

/**
 * What a model declared, brought within `RunResult`'s bounds before it is decoded: its summary
 * cut, a URL that is no web address (a `file:` link, a scheme of an app) or too long dropped. The
 * rest is left for the schema to judge.
 */
export const boundedResultOf = (
  declared: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> => ({
  ...declared,
  ...(typeof declared.summary === "string"
    ? { summary: declared.summary.slice(0, RESULT_SUMMARY_AT_MOST) }
    : {}),
  ...(typeof declared.url === "string" && !isResultUrl(declared.url) ? { url: null } : {}),
})
