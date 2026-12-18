import { Schema } from "effect"
import { Text } from "../values/Text.ts"

/**
 * Which window of my Claude plan's limits: the five hours of a session, the week, or the week of
 * one model (`QuotaWindow.model`).
 */
export const QuotaKind = Schema.Literals(["session", "week", "model"])
export type QuotaKind = typeof QuotaKind.Type

/**
 * A window of my Claude plan's limits, as Claude Code's `/usage` shows it: how much of it I used,
 * and when it starts again.
 */
export class QuotaWindow extends Schema.Class<QuotaWindow>("QuotaWindow")({
  kind: QuotaKind,
  /** The model of a `model` window, as Claude Code names it, e.g. `Fable`; `null` otherwise. */
  model: Schema.NullOr(Schema.String),
  /** The share of the window used, from 0 to 100. */
  utilization: Schema.Number,
  /** When it starts again, epoch milliseconds; `null` when Claude Code does not say. */
  resetsAt: Schema.NullOr(Schema.Number),
}) {}

/** Whether two reads of the windows say the same: the watch sends only what changed. */
export const sameQuota = (a: ReadonlyArray<QuotaWindow>, b: ReadonlyArray<QuotaWindow>) =>
  a.length === b.length &&
  a.every((window, i) => {
    const other = b[i]
    return (
      other !== undefined &&
      window.kind === other.kind &&
      window.model === other.model &&
      window.utilization === other.utilization &&
      window.resetsAt === other.resetsAt
    )
  })

/**
 * When a window would fill at the pace of the last half hour (`at`), between the pace of the last
 * fifteen minutes and that of the half hour (`earliest`, `latest`), before it resets at `resetsAt`.
 * A straight line, shown as a range: epoch ms each.
 */
export const QuotaForecast = Schema.Struct({
  window: Schema.Literals(["session", "week"]),
  at: Schema.Number,
  earliest: Schema.Number,
  latest: Schema.Number,
  resetsAt: Schema.Number,
})
export type QuotaForecast = typeof QuotaForecast.Type

/**
 * Who spent what Daive spent of Claude: a session I hold alone (`Mine`), the root of a run I
 * launched (`MyRun`), a rule (`Rule`, its `rule` as `<owner>/<id>`), or a plugin that opened the
 * session or launched the run alone (`Plugin`).
 */
export const SpendOwner = Schema.TaggedUnion({
  Mine: { session: Schema.String, title: Schema.String },
  MyRun: { run: Schema.String, label: Text },
  Rule: { rule: Schema.String, label: Text },
  Plugin: { plugin: Schema.String },
})
export type SpendOwner = typeof SpendOwner.Type

/** What tells two owners apart, for a key and for adding their spending up. */
export const spendOwnerKey = (owner: SpendOwner): string => {
  switch (owner._tag) {
    case "Mine":
      return `mine:${owner.session}`
    case "MyRun":
      return `run:${owner.run}`
    case "Rule":
      return `rule:${owner.rule}`
    case "Plugin":
      return `plugin:${owner.plugin}`
  }
}

/** A row of what Daive spent lately: an owner, or the others together (`owner: null`). */
export const SpendShare = Schema.Struct({
  owner: Schema.NullOr(SpendOwner),
  /** How many owners the row holds: 1 for an owner, more for the others. */
  count: Schema.Int,
  /** Its share of what Daive spent, from 0 to 1. */
  share: Schema.Number,
})
export type SpendShare = typeof SpendShare.Type

/**
 * What the header and the menu of Claude's limit read (`WatchQuota`): the windows as last read,
 * when, where the pace leads, and who spent what Daive spent in the last half hour.
 */
export const QuotaView = Schema.Struct({
  /** Empty when the limits do not apply (an API key) or were never read. */
  windows: Schema.Array(QuotaWindow),
  readAt: Schema.NullOr(Schema.Number),
  /** `null`: no limit in sight before the reset, or not enough readings to say. */
  forecast: Schema.NullOr(QuotaForecast),
  /** The top two, then one row for the others (`owner: null`). `share` from 0 to 1. */
  spend: Schema.Array(SpendShare),
  /** The window rose by 2 points or more in 30 minutes while Daive spent nothing. */
  outside: Schema.Boolean,
})
export type QuotaView = typeof QuotaView.Type
