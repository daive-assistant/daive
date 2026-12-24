import {
  lowered,
  lowestTrust,
  type TargetRef,
  type TargetSnapshot,
  type Trust,
  type Value,
} from "@daive/sdk/contracts"
import { TITLE_MAX } from "../../shared/index.ts"
import { type Held, idOfTarget, trustOf } from "./record.ts"
import type { Props } from "./statements.ts"
import { wordsOf } from "./words.ts"

/** A thing of my tools as the base copies it: what it says of itself in a line, never its text. */
export interface Copy {
  readonly ref: TargetRef
  /** The type of the ontology it is a thing of. */
  readonly type: string
  /** What the tool says, a `null` for what it does not. */
  readonly props: Props
  readonly trust: Trust
}

/** The most labels kept of one. */
const MAX_TAGS = 20

const textOf = (value: Value | undefined): string | null =>
  typeof value === "string" && value !== "" ? value : null

const tagsOf = (value: Value | undefined): ReadonlyArray<string> | null =>
  Array.isArray(value) && value.every((one) => typeof one === "string") ? value : null

/** `titleTrust`: who writes the titles of its kind. */
export const copyOf = (snapshot: TargetSnapshot, type: string, titleTrust: Trust): Copy => {
  const { ref, values } = snapshot
  return {
    ref,
    type,
    props: {
      title: snapshot.title.slice(0, TITLE_MAX) || snapshot.label,
      label: snapshot.label,
      url: snapshot.url,
      state: textOf(values.state) ?? textOf(values.status) ?? snapshot.stages[0] ?? null,
      tags: (tagsOf(values.labels) ?? tagsOf(values.tags) ?? []).slice(0, MAX_TAGS),
    },
    trust: lowered(titleTrust, snapshot.outside),
  }
}

/** The properties of a copy that nobody but its tool changes: an undo does not look at them. */
export const COPIED = ["title", "label", "url", "state", "tags", "daive_trust"]

const same = (a: Value | undefined, b: Value | undefined): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * What bringing `held` up to date with `copy` changes, or `null` when it already is. What was once
 * from outside stays so: the summary Claude made of it may hold it.
 */
export const updateOf = (held: Held, copy: Copy): Props | null => {
  const now = { ...copy.props, daive_trust: lowestTrust([copy.trust, trustOf(held.props)]) }
  if (Object.entries(now).every(([name, value]) => same(held.props[name], value))) return null
  const words = wordsOf({ ...held.props, ...now })
  return words === held.props.daive_words
    ? now
    : { ...now, daive_words: words, daive_embedded: null, daive_embedding: null }
}

/** The whole of a new one. */
export const newCopy = (copy: Copy, at: number, base: string): Props => ({
  ...copy.props,
  daive_base: base,
  daive_id: idOfTarget(copy.ref),
  daive_kind: copy.ref.kind,
  daive_target: copy.ref.id,
  daive_by: "tool",
  daive_at: at,
  daive_trust: copy.trust,
  daive_words: wordsOf(copy.props),
})
