import { type Issue, issueOf, type Text } from "@daive/sdk/contracts"
import { KnowledgeMessages as M } from "../../messages.ts"
import {
  isEmpty,
  type Ontology,
  relationIssues,
  SUMMARY_MAX,
  TEXT_MAX,
  TITLE_MAX,
  typeOfKind,
  writtenIssues,
} from "../../shared/index.ts"
import type { Changes, EndWrite, ThingWrite } from "../ports.ts"
import type { RelationChange, ThingChange } from "./batch.ts"
import { type Copy, newCopy } from "./copy.ts"
import {
  authorOf,
  type Held,
  idOfTarget,
  isField,
  isOfTool,
  keyOf,
  proofProps,
  type Stamp,
  titleOf,
} from "./record.ts"
import type { Edge, EdgeSet, LinkSeen, NodeSet, Props, WriteParams } from "./statements.ts"
import { wordsOf } from "./words.ts"

/** Everything a write is decided on, read before it: the decision itself is pure. */
export interface Asked {
  readonly ontology: Ontology
  readonly stamp: Stamp
  readonly changes: Changes
  /** The things of the base the changes name, by id. */
  readonly held: ReadonlyMap<string, Held>
  /** Their relations: those among them, every one of the things to remove, those to remove. */
  readonly edges: ReadonlyArray<Edge>
  /** The things of my tools the changes name that the base has not, by id. */
  readonly copies: ReadonlyMap<string, Copy>
  /** An id for each thing written and one for each relation: used by the new ones. */
  readonly newIds: {
    readonly things: ReadonlyArray<string>
    readonly relations: ReadonlyArray<string>
  }
}

export interface Planned {
  readonly params: WriteParams
  readonly things: ReadonlyArray<ThingChange>
  readonly relations: ReadonlyArray<RelationChange>
  /** The id of each thing written, in their order. */
  readonly ids: ReadonlyArray<string>
  /** Each relation written, as it will be, in their order. */
  readonly edges: ReadonlyArray<Edge>
}

/** `props` where each name `set` touches is what it was in `held`. */
export const beforeOf = (held: Props, set: Props): Props =>
  Object.fromEntries(Object.keys(set).map((name) => [name, held[name] ?? null]))

/** What is not kept of a change: a cache the base makes again. */
export const withoutCache = (props: Props): Props =>
  Object.fromEntries(
    Object.entries(props).filter(
      ([name]) => name !== "daive_embedding" && name !== "daive_embedded",
    ),
  )

const NO_EMBEDDING: Props = { daive_embedded: null, daive_embedding: null }

const sizeIssues = (thing: ThingWrite): ReadonlyArray<Issue> =>
  (
    [
      ["title", thing.title, TITLE_MAX],
      ["text", thing.text, TEXT_MAX],
      ["summary", thing.summary, SUMMARY_MAX],
    ] as const
  ).flatMap(([name, text, max]) =>
    text !== null && text.length > max ? [issueOf(M.text("refused.tooLong", { max }), name)] : [],
  )

/** What `asked` would write, or why it is not written, by place (`things.0.title`). */
export const planWrite = (asked: Asked): Planned | { readonly issues: ReadonlyArray<Issue> } => {
  const { ontology, stamp, changes, held, edges, copies, newIds } = asked
  const { writing, at } = stamp
  const { base } = ontology
  const issues: Array<Issue> = []
  const refuse = (text: Text, place: string) => issues.push(issueOf(text, place))

  const nodes = new Map<string, NodeSet>()
  const thingChanges: Array<ThingChange> = []
  const titles = new Map<string, string>()
  const types = new Map<string, string>()
  for (const one of held.values()) {
    titles.set(one.id, titleOf(one))
    types.set(one.id, one.type)
  }

  // ——— What goes, first: nothing of the same write may stand on it ———
  const gone = new Set<string>()
  const cut = new Map<string, Edge>()
  const mayRemove = (props: Props) => writing.by === "me" || authorOf(props) === "claude"
  changes.remove.forEach((id, i) => {
    const place = `remove.${i}`
    const thing = held.get(id)
    const relation = edges.find((one) => one.id === id)
    if (thing !== undefined) {
      const own = edges.filter((one) => one.from === id || one.to === id)
      if (!mayRemove(thing.props) || !own.every((one) => mayRemove(one.props))) {
        refuse(M.text("refused.notClaudes"), place)
      }
      gone.add(id)
      for (const one of own) cut.set(one.id, one)
    } else if (relation !== undefined) {
      if (!mayRemove(relation.props)) refuse(M.text("refused.notClaudes"), place)
      cut.set(relation.id, relation)
    } else {
      refuse(M.text("refused.unknown"), place)
    }
  })

  // ——— My own things ———
  const names = new Map<string, string>()
  const ids = changes.things.map((thing, i) => {
    const place = (issue: Issue): Issue => ({
      ...issue,
      at: issue.at === undefined ? `things.${i}` : `things.${i}.${issue.at}`,
    })
    const id = thing.id ?? newIds.things[i] ?? ""
    const before = thing.id === null ? undefined : held.get(thing.id)
    if (thing.as !== null) {
      if (names.has(thing.as))
        refuse(M.text("refused.nameTwice", { name: thing.as }), `things.${i}.as`)
      names.set(thing.as, id)
    }
    if ((thing.id !== null && before === undefined) || gone.has(id) || nodes.has(id)) {
      refuse(M.text("refused.unknown"), `things.${i}.id`)
      return id
    }
    if (before !== undefined && writing.by === "claude" && authorOf(before.props) === "me") {
      refuse(M.text("refused.mine"), `things.${i}.id`)
    }
    if (before !== undefined && isOfTool(before)) {
      refuse(M.text("thing.ofTool", { type: before.type }), `things.${i}.id`)
    }
    const fields = Object.fromEntries(
      Object.entries(thing.fields).filter(([, value]) => !isEmpty(value)),
    )
    const judged = [
      ...writtenIssues(ontology, { type: thing.type, title: thing.title, fields }),
      ...sizeIssues(thing),
    ]
    issues.push(...judged.map(place))

    // What the ontology has no field for any more is mine to take care of, never Claude's to erase.
    const known = new Set(
      ontology.types.find(({ name }) => name === thing.type)?.fields?.map(({ name }) => name),
    )
    const said: Props = {
      ...Object.fromEntries(
        Object.keys(before?.props ?? {})
          .filter((name) => isField(name) && (writing.by === "me" || known.has(name)))
          .map((name) => [name, null]),
      ),
      ...fields,
      title: thing.title,
      text: thing.text === "" ? null : thing.text,
      summary: thing.summary === "" ? null : thing.summary,
    }
    const words = wordsOf({ ...before?.props, ...said })
    const set: Props = {
      ...said,
      ...proofProps(stamp, thing.quote, before?.props ?? null),
      daive_words: words,
      ...(before === undefined ? { daive_base: base, daive_id: id } : {}),
      ...(before !== undefined && before.props.daive_words === words ? {} : NO_EMBEDDING),
    }
    nodes.set(id, {
      key: keyOf(base, id),
      was: before?.type ?? null,
      type: thing.type,
      set,
    })
    titles.set(id, thing.title)
    types.set(id, thing.type)
    thingChanges.push({
      id,
      title: thing.title,
      before:
        before === undefined
          ? null
          : { type: before.type, props: withoutCache(beforeOf(before.props, set)) },
      after: { type: thing.type, props: withoutCache(set) },
    })
    return id
  })

  // ——— The things of my tools ———
  /** The id of what `end` names, copied in the base when it is not there; `null` once refused. */
  const idOf = (end: EndWrite, place: string): string | null => {
    if ("as" in end) {
      const id = names.get(end.as)
      if (id === undefined) refuse(M.text("refused.noSuchName", { name: end.as }), place)
      return id ?? null
    }
    const id = "id" in end ? end.id : idOfTarget(end.ref)
    if (gone.has(id)) {
      refuse(M.text("refused.unknown"), place)
      return null
    }
    if (types.has(id)) return id
    if ("id" in end) {
      refuse(M.text("refused.unknown"), place)
      return null
    }
    const copy = copies.get(id)
    if (copy === undefined) {
      refuse(
        typeOfKind(ontology, end.ref.kind) === undefined
          ? M.text("refused.noTypeOfKind", { kind: end.ref.kind })
          : M.text("refused.targetGone"),
        place,
      )
      return null
    }
    const set = { ...newCopy(copy, at, base), ...NO_EMBEDDING }
    nodes.set(id, { key: keyOf(base, id), was: null, type: copy.type, set })
    titles.set(id, String(copy.props.label ?? copy.props.title))
    types.set(id, copy.type)
    thingChanges.push({
      id,
      title: String(copy.props.title),
      before: null,
      after: { type: copy.type, props: withoutCache(set) },
    })
    return id
  }
  changes.targets.forEach((ref, i) => {
    idOf({ ref }, `targets.${i}`)
  })
  changes.summaries.forEach(({ of, summary }, i) => {
    const place = `summaries.${i}`
    const id = idOf(of, `${place}.of`)
    if (id === null) return
    const before = held.get(id)
    const node = nodes.get(id)
    const props = node?.set ?? before?.props ?? {}
    if (typeof (props.daive_target ?? null) !== "string") {
      refuse(M.text("refused.summaryOfMine"), `${place}.of`)
      return
    }
    if (summary.length > SUMMARY_MAX) {
      refuse(M.text("refused.tooLong", { max: SUMMARY_MAX }), `${place}.summary`)
      return
    }
    const { daive_trust } = proofProps(stamp, null, props)
    const set: Props = {
      summary,
      daive_at: at,
      daive_trust: daive_trust ?? "outside",
      daive_words: wordsOf({ ...props, summary }),
      ...NO_EMBEDDING,
    }
    const index = thingChanges.findIndex((one) => one.id === id)
    const change = thingChanges[index]
    if (node !== undefined && change?.after != null) {
      nodes.set(id, { ...node, set: { ...node.set, ...set } })
      thingChanges[index] = {
        ...change,
        after: { ...change.after, props: withoutCache({ ...change.after.props, ...set }) },
      }
      return
    }
    if (before === undefined) return
    nodes.set(id, { key: keyOf(base, id), was: before.type, type: before.type, set })
    thingChanges.push({
      id,
      title: titleOf(before),
      before: { type: before.type, props: withoutCache(beforeOf(before.props, set)) },
      after: { type: before.type, props: withoutCache(set) },
    })
  })

  // ——— Relations ———
  const relations = new Map<string, EdgeSet>()
  const relationChanges = new Map<string, RelationChange>()
  const links = new Map<string, LinkSeen>()
  for (const one of cut.values()) links.set(one.id, linkSeen(base, one, one.at))
  const sentence = (one: { readonly from: string; readonly name: string; readonly to: string }) =>
    `${titles.get(one.from) ?? one.from} ${one.name} ${titles.get(one.to) ?? one.to}`
  const written = changes.relations.flatMap((relation, i): ReadonlyArray<Edge> => {
    const place = `relations.${i}`
    const from = idOf(relation.from, `${place}.from`)
    const to = idOf(relation.to, `${place}.to`)
    if (from === null || to === null) return []
    const { name } = relation
    const ends = { from: types.get(from) ?? "", to: types.get(to) ?? "" }
    if (from === to) refuse(M.text("refused.toItself"), place)
    const wrong = relationIssues(ontology, { name, ...ends })
    issues.push(...wrong.map((issue) => ({ ...issue, at: place })))
    // A hand may have made several of them: mine first.
    const pairs = edges.filter(
      (one) => one.name === name && one.from === from && one.to === to && !cut.has(one.id),
    )
    const mine = pairs.find((one) => authorOf(one.props) === "me")
    // Mine says it already: Claude has nothing to add to it.
    if (mine !== undefined && writing.by === "claude") return [mine]
    const known = mine ?? pairs[0]
    const pair = JSON.stringify([name, from, to])
    const id = known?.id ?? relationChanges.get(pair)?.id ?? newIds.relations[i] ?? ""
    const set: Props = { daive_id: id, ...proofProps(stamp, relation.quote, known?.props ?? null) }
    relations.set(pair, { id, name, from: keyOf(base, from), to: keyOf(base, to), set })
    links.set(id, linkSeen(base, { id, name, from, to }, known?.at ?? -1))
    relationChanges.set(pair, {
      id,
      title: sentence({ from, name, to }),
      name,
      from,
      to,
      before: known === undefined ? null : beforeOf(known.props, set),
      after: set,
    })
    return [{ id, name, from, fromLabels: [ends.from], to, toLabels: [ends.to], at, props: set }]
  })

  if (issues.length > 0) return { issues }

  const removedThings = [...gone].flatMap((id): ReadonlyArray<ThingChange> => {
    const one = held.get(id)
    return one === undefined
      ? []
      : [
          {
            id,
            title: titleOf(one),
            before: { type: one.type, props: withoutCache(one.props) },
            after: null,
          },
        ]
  })
  const removedRelations = [...cut.values()].map(
    (one): RelationChange => ({
      id: one.id,
      title: sentence(one),
      name: one.name,
      from: one.from,
      to: one.to,
      before: { ...one.props, daive_id: one.id },
      after: null,
    }),
  )
  const standing = new Set([
    ...nodes.keys(),
    ...gone,
    ...[...relationChanges.values(), ...removedRelations].flatMap(({ from, to }) => [from, to]),
  ])
  return {
    params: {
      base,
      seen: seenOf(base, standing, held),
      links: [...links.values()],
      cut: [...cut.keys()],
      gone: [...gone].map((id) => keyOf(base, id)),
      things: [...nodes.values()],
      relations: [...relations.values()],
    },
    things: [...thingChanges, ...removedThings],
    relations: [...relationChanges.values(), ...removedRelations],
    ids,
    edges: written,
  }
}

/** The things a write stands on, in one order for every Daive: two writes never wait for each other. */
export const seenOf = (
  base: string,
  ids: Iterable<string>,
  held: ReadonlyMap<string, Held>,
): WriteParams["seen"] =>
  [...new Set(ids)].toSorted().map((id) => ({ key: keyOf(base, id), at: seenAt(held.get(id)) }))

export const linkSeen = (
  base: string,
  { id, name, from, to }: Pick<Edge, "id" | "name" | "from" | "to">,
  at: number,
): LinkSeen => ({ id, name, from: keyOf(base, from), to: keyOf(base, to), at })

/** When a thing was last written, as `write` compares it: -1 when it must not be there. */
const seenAt = (held: Held | undefined): number => {
  if (held === undefined) return -1
  const at = held.props.daive_at
  return typeof at === "number" ? at : 0
}
