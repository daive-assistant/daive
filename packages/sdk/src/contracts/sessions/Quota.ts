import { Schema } from "effect"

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
