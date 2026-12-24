import {
  type Issue,
  lowestTrust,
  plainLine,
  type TargetRef,
  type Trust,
  targetKey,
} from "@daive/sdk/contracts"
import {
  type Author,
  type Ontology,
  type Proof,
  QUOTE_MAX,
  RESERVED_FIELDS,
  RESERVED_PREFIX,
  type Relation,
  relationIssues,
  THING_LABEL,
  type Thing,
  type ThingRow,
  thingIssues,
  typeNamed,
} from "../../shared/index.ts"
import type { Writing } from "../ports.ts"
import type { Edge, Node, Props } from "./statements.ts"

/**
 * Things and relations as Neo4j holds them, read as the pages and Claude read them. A hand may have
 * changed any of it there: what is not what Daive writes is read as well as it can, never refused.
 */

/** The key of a thing in the whole database, two bases of which may hold the same id. */
export const keyOf = (base: string, id: string): string => `${base}/${id}`

/** The id of the thing a target of my tools is. */
export const idOfTarget = (ref: TargetRef): string => targetKey(ref)

/** A thing of the base, as it is there. */
export interface Held {
  readonly id: string
  readonly type: string
  readonly props: Props
}

const textIn = (props: Props, name: string): string | null => {
  const value = props[name]
  return typeof value === "string"
    ? value === ""
      ? null
      : value
    : typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : null
}

const numberIn = (props: Props, name: string): number => {
  const value = props[name]
  return typeof value === "number" ? value : 0
}

/** The type its labels say: one of the ontology, else the first that is not Daive's own. */
export const typeOfLabels = (labels: ReadonlyArray<string>, ontology: Ontology): string => {
  const own = labels.filter((label) => label !== THING_LABEL).toSorted()
  return own.find((label) => typeNamed(ontology, label) !== undefined) ?? own[0] ?? ""
}

/** `null` for a node without an id of Daive's: a hand made it, and nothing can name it. */
export const heldOf = (node: Node, ontology: Ontology): Held | null => {
  const id = textIn(node.props, "daive_id")
  if (id === null) return null
  return {
    id,
    type: typeOfLabels(node.labels, ontology),
    props: Object.fromEntries(Object.entries(node.props).filter(([, value]) => value !== null)),
  }
}

/** Who wrote it. What does not say is mine: nobody but me writes there by hand. */
export const authorOf = (props: Props): Author => {
  const by = props.daive_by
  return by === "claude" || by === "tool" ? by : "me"
}

/** What says nothing was made there by hand, by me; what says anything else is trusted the least. */
export const trustOf = (props: Props): Trust => {
  const trust = props.daive_trust ?? "own"
  return trust === "own" || trust === "team" ? trust : "outside"
}

export const isOfTool = (held: Held): boolean => textIn(held.props, "daive_target") !== null

const proofOf = (props: Props, at = numberIn(props, "daive_at")): Proof => ({
  by: authorOf(props),
  at,
  batch: textIn(props, "daive_batch"),
  session: textIn(props, "daive_session"),
  source: textIn(props, "daive_source"),
  quote: textIn(props, "daive_quote"),
  trust: trustOf(props),
})

/** Whether `name` is a field of mine: every other property is what each thing has. */
export const isField = (name: string): boolean =>
  !RESERVED_FIELDS.includes(name) && !name.startsWith(RESERVED_PREFIX)

const fieldsOf = (props: Props): Props =>
  Object.fromEntries(Object.entries(props).filter(([name]) => isField(name)))

export const titleOf = (held: Held): string => textIn(held.props, "title") ?? held.id

const SUMMARY_SHOWN = 240

const webUrl = (url: string | null): string | null =>
  url !== null && /^https?:\/\//i.test(url) ? url : null

/** What of a thing no longer fits the ontology. */
export const issuesOf = (held: Held, ontology: Ontology): ReadonlyArray<Issue> =>
  thingIssues(ontology, {
    type: held.type,
    title: textIn(held.props, "title") ?? "",
    fields: fieldsOf(held.props),
    ofTool: isOfTool(held),
  })

export const rowOf = (held: Held, ontology: Ontology): ThingRow => {
  const { id, type, props } = held
  const text = textIn(props, "text")
  return {
    id,
    type,
    title: titleOf(held),
    label: textIn(props, "label"),
    summary: textIn(props, "summary") ?? (text === null ? null : plainLine(text, SUMMARY_SHOWN)),
    proof: proofOf(props),
    issues: issuesOf(held, ontology),
  }
}

export const thingOf = (held: Held, ontology: Ontology): Thing => {
  const { props } = held
  const kind = textIn(props, "daive_kind")
  const target = textIn(props, "daive_target")
  return {
    ...rowOf(held, ontology),
    summary: textIn(props, "summary"),
    text: textIn(props, "text"),
    fields: fieldsOf(props),
    target:
      kind === null || target === null
        ? null
        : {
            kind,
            id: target,
            url: webUrl(textIn(props, "url")),
            state: textIn(props, "state"),
            tags: Array.isArray(props.tags) ? props.tags.map(String) : [],
          },
  }
}

export const relationOf = (edge: Edge, ontology: Ontology): Relation => ({
  id: edge.id,
  name: edge.name,
  from: edge.from,
  to: edge.to,
  proof: proofOf(edge.props, edge.at),
  issues: relationIssues(ontology, {
    name: edge.name,
    from: typeOfLabels(edge.fromLabels, ontology),
    to: typeOfLabels(edge.toLabels, ontology),
  }),
})

/** What a write says of itself on everything it writes. */
export interface Stamp {
  readonly writing: Writing
  readonly at: number
  readonly batch: string
}

/**
 * The proof `stamp` puts on what `before` was (`null`: nothing). What came from outside stays from
 * outside, whoever changes it; what I correct keeps where it was learned.
 */
export const proofProps = (
  { writing, at, batch }: Stamp,
  quote: string | null,
  before: Props | null,
): Props => {
  const kept = (name: string) =>
    writing.by === "me" && before !== null ? (before[name] ?? null) : null
  return {
    daive_by: writing.by,
    daive_at: at,
    daive_batch: batch,
    daive_session: writing.session ?? kept("daive_session"),
    daive_source: writing.source ?? kept("daive_source"),
    daive_quote: quote?.slice(0, QUOTE_MAX) ?? kept("daive_quote"),
    daive_trust: lowestTrust([writing.trust, ...(before === null ? [] : [trustOf(before)])]),
  }
}
