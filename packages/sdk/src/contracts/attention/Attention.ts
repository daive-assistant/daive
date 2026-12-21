import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { AttentionMessages } from "./messages.ts"

/**
 * What a line of the desk asks of me: an answer (a request, a run's wait), a go-ahead (a run held
 * before it starts), an act on something broken, or a read of something done.
 */
export const AttentionGroup = Schema.Literals(["answer", "approve", "broken", "review"])
export type AttentionGroup = typeof AttentionGroup.Type

/**
 * The five places of the order, the first first: what stops if I say nothing (`expiring`), what
 * blocks a work until I answer (`blocking`), what starts on my yes (`approve`), what stays broken
 * until I act (`broken`), what is done and unread (`review`).
 */
export const AttentionTier = Schema.Literals([
  "expiring",
  "blocking",
  "approve",
  "broken",
  "review",
])
export type AttentionTier = typeof AttentionTier.Type

/** What a line is about, by reference: never a word of it. */
export const AttentionSource = Schema.TaggedUnion({
  Request: { session: Schema.String, request: Schema.String },
  /** `wait`: which of its waits; `null` for a run held, broken, ended, or waiting with none. */
  Run: { id: Schema.String, wait: Schema.NullOr(Schema.String) },
  Session: { id: Schema.String },
  /** Claude answered my review: `round` is its number in the session. */
  Review: { session: Schema.String, round: Schema.Number },
  /** Two sessions change the same lines in two worktrees: the radar's collision `id`. */
  Collision: { id: Schema.String },
  /** A plugin's row: not emitted in this version. */
  Row: { plugin: Schema.String, kind: Schema.String, id: Schema.String },
})
export type AttentionSource = typeof AttentionSource.Type

/** One thing that waits for me, as the desk shows it: one thing, one line. */
export class AttentionItem extends Schema.Class<AttentionItem>("AttentionItem")({
  /**
   * One per occurrence: `request:<session>:<request>`, `run:<id>:<wait>`, `run:<id>:waiting`,
   * `run:<id>:approval`, `run:<id>:<status>@<at>`, `notice:<id>`, `session-cut:<id>@<updatedAt>`,
   * `review:<session>:<round id>@<answeredAt>`, `collision:<id>@<since>`.
   */
  id: Schema.String,
  group: AttentionGroup,
  tier: AttentionTier,
  source: AttentionSource,
  title: Text,
  /** Where: `daive · feat/auth`, `for fix-ci on team/api!42`. */
  context: Schema.NullOr(Text),
  /** What waits, never a time: the web says `since` and `expiresAt`. */
  why: Text,
  since: Schema.Number,
  /** When Claude stops for want of an answer; `null` when nothing expires. */
  expiresAt: Schema.NullOr(Schema.Number),
  snoozedUntil: Schema.NullOr(Schema.Number),
  /** Where I answer it: a route of the app. */
  href: Schema.String,
  /** What "done" does to it; `null` when only an answer ends it. */
  done: Schema.NullOr(Schema.Literals(["dismiss", "read", "hide"])),
}) {}

/** Why it is at this place: what my silence costs, and the moment it is sorted by. */
export const becauseOf = (item: Pick<AttentionItem, "tier" | "since" | "expiresAt">): Text =>
  AttentionMessages.text(`because.${item.tier}`, { at: item.expiresAt ?? item.since })

/** What waits for me, ranked; what I snoozed apart. */
export const AttentionView = Schema.Struct({
  items: Schema.Array(AttentionItem),
  snoozed: Schema.Array(AttentionItem),
  /** The soonest `expiresAt` of `items`: the tab's hourglass. */
  nextDeadline: Schema.NullOr(Schema.Number),
})
export type AttentionView = typeof AttentionView.Type
