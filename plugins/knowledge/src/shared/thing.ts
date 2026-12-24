import { Issue, Trust, Value } from "@daive/sdk/contracts"
import { Schema } from "effect"

/** What the graph holds, as the pages and Claude read it. */

/** Who wrote a thing or a relation. What I wrote or corrected is mine, and Claude never changes it. */
export const Author = Schema.Literals(["me", "claude", "tool"])
export type Author = typeof Author.Type

/** Where a thing or a relation comes from. */
export const Proof = Schema.Struct({
  by: Author,
  /** Epoch ms. */
  at: Schema.Number,
  /** The write it was last changed by (`Batch.id`); `null` for a thing copied from a tool. */
  batch: Schema.NullOr(Schema.String),
  /** The session it was learned in; `null` when it was not in one. */
  session: Schema.NullOr(Schema.String),
  /** What it was learned from, in words (`Session « Fix the webhook »`, `ENG-7`). */
  source: Schema.NullOr(Schema.String),
  /** The sentence that says it, 300 characters at most. */
  quote: Schema.NullOr(Schema.String),
  /** `outside`: it holds text that anybody may have written. */
  trust: Trust,
})
export type Proof = typeof Proof.Type

export const QUOTE_MAX = 300
export const TITLE_MAX = 200
export const TEXT_MAX = 20_000
export const SUMMARY_MAX = 600

/** A thing as a list shows it. */
export const ThingRow = Schema.Struct({
  /** Its key in the base: what every tool and every page names it by. */
  id: Schema.String,
  type: Schema.String,
  title: Schema.String,
  /** The reference of a thing of a tool (`ENG-7`); `null` for mine. */
  label: Schema.NullOr(Schema.String),
  /** A short one: written by the agent, or the start of its text. */
  summary: Schema.NullOr(Schema.String),
  proof: Proof,
  /** What no longer fits the ontology. */
  issues: Schema.Array(Issue),
})
export type ThingRow = typeof ThingRow.Type

/** A thing, whole: its `summary` is the one written for it alone, `null` without one. */
export const Thing = Schema.Struct({
  ...ThingRow.fields,
  /** Markdown; `null` without one, and for a thing of a tool. */
  text: Schema.NullOr(Schema.String),
  /** Its fields by name, those the ontology no longer has included. */
  fields: Schema.Record(Schema.String, Value),
  /** Of a thing of a tool: what it is there. */
  target: Schema.NullOr(
    Schema.Struct({
      kind: Schema.String,
      id: Schema.String,
      url: Schema.NullOr(Schema.String),
      state: Schema.NullOr(Schema.String),
      tags: Schema.Array(Schema.String),
    }),
  ),
})
export type Thing = typeof Thing.Type

/** A relation between two things. */
export const Relation = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  from: Schema.String,
  to: Schema.String,
  proof: Proof,
  issues: Schema.Array(Issue),
})
export type Relation = typeof Relation.Type

/** Some things and the relations among them. */
export const Graph = Schema.Struct({
  things: Schema.Array(ThingRow),
  relations: Schema.Array(Relation),
  /** More was there than is given. */
  cut: Schema.Boolean,
})
export type Graph = typeof Graph.Type

/** What a search found, the best first. `meaning`: whether it could compare the meanings. */
export const Found = Schema.Struct({ things: Schema.Array(ThingRow), meaning: Schema.Boolean })
export type Found = typeof Found.Type

/** The most a page or a tool gets at once. */
export const LIMITS = { search: 20, around: 60, page: 50, rows: 200 } as const

/** One write in the base, kept on this machine so that it can be undone. */
export const Batch = Schema.Struct({
  id: Schema.String,
  at: Schema.Number,
  by: Author,
  session: Schema.NullOr(Schema.String),
  source: Schema.NullOr(Schema.String),
  /** How many it added, changed and removed, things and relations together. */
  added: Schema.Number,
  changed: Schema.Number,
  removed: Schema.Number,
  /** The titles of the first things it wrote. */
  titles: Schema.Array(Schema.String),
  undone: Schema.Boolean,
})
export type Batch = typeof Batch.Type

/** What an undo did: what changed since then stays, and is named. */
export const Undone = Schema.Struct({
  restored: Schema.Number,
  /** The titles of what was left as it is, changed since. */
  kept: Schema.Array(Schema.String),
})
export type Undone = typeof Undone.Type
