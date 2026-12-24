import { type InputSpec, isRequired, literal, type Value } from "@daive/sdk/contracts"
import {
  CONTRADICTS,
  isEmpty,
  isOfTools,
  type Ontology,
  type OntologyType,
  type Relation,
  type Thing,
  type ThingInput,
  type ThingPage,
  type ThingRow,
  typeNamed,
} from "../../shared/index.ts"

/** A thing, as its page shows it and as its form holds it. Pure. */

/** The types I may write a thing of. */
export const mineOf = (ontology: Ontology): ReadonlyArray<OntologyType> =>
  ontology.types.filter((one) => !isOfTools(one))

/** The fields of a type, as the inputs of a form. */
export const inputsOf = (type: OntologyType | undefined): ReadonlyArray<InputSpec> =>
  (type?.fields ?? []).map(({ name, type, label, description, required }) => ({
    name,
    type,
    label,
    ...(description === "" ? {} : { help: literal(description) }),
    ...(required === undefined ? {} : { required }),
  }))

/** The fields a thing holds that its type does not have, or no longer. */
export const straysOf = (
  type: OntologyType | undefined,
  fields: Readonly<Record<string, Value>>,
): ReadonlyArray<string> =>
  Object.keys(fields).filter((name) => !type?.fields?.some((one) => one.name === name))

export const NEW_THING = (type: string): ThingInput => ({ type, title: "", text: null, fields: {} })

export const draftOf = ({ type, title, text, fields }: Thing): ThingInput => ({
  type,
  title,
  text,
  fields,
})

/** What is sent of a form: what its type has, and nothing empty. A switch I left alone says no. */
export const sentOf = (ontology: Ontology, draft: ThingInput): ThingInput => {
  const type = typeNamed(ontology, draft.type)
  const strays = straysOf(type, draft.fields)
  const unticked = (type?.fields ?? []).filter(
    (one) => one.type === "boolean" && isRequired(one) && isEmpty(draft.fields[one.name]),
  )
  const text = draft.text?.trim() ?? ""
  return {
    type: draft.type,
    title: draft.title.trim(),
    text: text === "" ? null : text,
    fields: Object.fromEntries([
      ...Object.entries(draft.fields).filter(
        ([name, value]) => !strays.includes(name) && !isEmpty(value),
      ),
      ...unticked.map((one) => [one.name, false] as const),
    ]),
  }
}

export const isSame = (a: ThingInput, b: ThingInput): boolean =>
  JSON.stringify([a.type, a.title, a.text ?? "", a.fields]) ===
  JSON.stringify([b.type, b.title, b.text ?? "", b.fields])

// ——— Its relations ———

export type Direction = "out" | "in"

export interface RelationGroup {
  readonly name: string
  readonly direction: Direction
  readonly items: ReadonlyArray<{
    readonly relation: Relation
    /** The other end; absent when the graph around was cut before it. */
    readonly other: ThingRow | undefined
  }>
}

/** The relations of a thing by name, those that leave it first. What it contradicts is said apart. */
export const groupsOf = ({ thing, around }: ThingPage): ReadonlyArray<RelationGroup> => {
  const groups = new Map<string, RelationGroup>()
  for (const relation of around.relations) {
    if (relation.name === CONTRADICTS) continue
    const direction = relation.from === thing.id ? "out" : relation.to === thing.id ? "in" : null
    if (direction === null) continue
    const otherId = direction === "out" ? relation.to : relation.from
    const key = `${direction}:${relation.name}`
    const other = around.things.find((one) => one.id === otherId)
    const group = groups.get(key) ?? { name: relation.name, direction, items: [] }
    groups.set(key, { ...group, items: [...group.items, { relation, other }] })
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(a.direction === "in") - Number(b.direction === "in") || a.name.localeCompare(b.name),
  )
}

/** What it contradicts, with the relation that says so when the page has it. */
export const contradictionsOf = ({ thing, around, contradicts }: ThingPage) =>
  contradicts.map((id) => ({
    id,
    other: around.things.find((one) => one.id === id),
    relation: around.relations.find(
      (one) =>
        one.name === CONTRADICTS &&
        ((one.from === thing.id && one.to === id) || (one.to === thing.id && one.from === id)),
    ),
  }))

/** A relation I may write from a thing: its way, and the types its other end may have. */
export interface LinkChoice {
  readonly key: string
  readonly name: string
  readonly direction: Direction
  readonly description: string
  readonly types: ReadonlyArray<string>
}

export const linkChoicesOf = (ontology: Ontology, type: string): ReadonlyArray<LinkChoice> => [
  ...ontology.relations.flatMap(
    ({ name, description, from, to }): ReadonlyArray<LinkChoice> => [
      ...(from.includes(type)
        ? [{ key: `out:${name}`, name, direction: "out" as const, description, types: to }]
        : []),
      ...(to.includes(type)
        ? [{ key: `in:${name}`, name, direction: "in" as const, description, types: from }]
        : []),
    ],
  ),
  {
    key: `out:${CONTRADICTS}`,
    name: CONTRADICTS,
    direction: "out",
    description: "",
    types: ontology.types.map((one) => one.name),
  },
]

/** Several lists as one, the first of each, then the second of each: none hides another. */
export const interleaved = <A>(lists: ReadonlyArray<ReadonlyArray<A>>): ReadonlyArray<A> =>
  Array.from({ length: Math.max(0, ...lists.map((one) => one.length)) }, (_, i) =>
    lists.flatMap((one) => one.slice(i, i + 1)),
  ).flat()

/** The kinds of my tools the types `types` come from, each with its type. */
export const kindsOf = (
  ontology: Ontology,
  types: ReadonlyArray<string>,
): ReadonlyMap<string, string> =>
  new Map(
    ontology.types.flatMap((type) =>
      types.includes(type.name) ? (type.from ?? []).map((kind) => [kind, type.name] as const) : [],
    ),
  )
