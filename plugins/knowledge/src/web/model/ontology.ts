import { type Issue, literal } from "@daive/sdk/contracts"
import {
  emptyOntology,
  isOfTools,
  type Ontology,
  type OntologyRelation,
  type OntologyType,
  type Rename,
  type Suggestion,
} from "../../shared/index.ts"

/** The ontology as its editor changes it. Pure. */

export type What = "type" | "relation"

/** What the panel edits: a type or a relation, by its name. */
export interface Picked {
  readonly what: What
  readonly name: string
}

/** What the editor holds: the ontology I write, and what of it is on disk. */
export interface Draft {
  readonly document: Ontology
  /** What the draft's file says, or what a draft not made yet starts from. */
  readonly saved: Ontology
  /** The digest of the draft's file; `null` before it is made. */
  readonly base: string | null
  /** The names I changed since the ontology as saved: its things follow. */
  readonly renames: ReadonlyArray<Rename>
}

export const draftOf = (
  document: Ontology,
  base: string | null,
  renames: ReadonlyArray<Rename> = [],
): Draft => ({ document, saved: document, base, renames })

export const saidBy = (document: Ontology): string => JSON.stringify(document)

export const isDirty = (draft: Draft): boolean => saidBy(draft.document) !== saidBy(draft.saved)

/** The first ontology of a project, on a base of its own: the team shares its key through git. */
export const firstOntology = (random: number): Ontology =>
  emptyOntology(`base-${random.toString(36).slice(2, 10).padEnd(8, "0")}`)

const NAME_MAX = 40

/** `merge request` is `MergeRequest`; empty when nothing typed makes a name. */
export const typeNameOf = (typed: string): string =>
  typed
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^A-Za-z0-9]+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("")
    .replace(/^[0-9]+/, "")
    .slice(0, NAME_MAX)

/** `found in` is `FOUND_IN`; empty when nothing typed makes a name. */
export const relationNameOf = (typed: string): string =>
  typed
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^[^A-Z]+/, "")
    .slice(0, NAME_MAX)
    .replace(/_+$/, "")

export const nameOf = (what: What, typed: string): string =>
  what === "type" ? typeNameOf(typed) : relationNameOf(typed)

const listOf = (ontology: Ontology, what: What): ReadonlyArray<{ readonly name: string }> =>
  what === "type" ? ontology.types : ontology.relations

export const has = (ontology: Ontology, { what, name }: Picked): boolean =>
  listOf(ontology, what).some((one) => one.name === name)

/** `stem`, or the first of `stem2`, `stem3`… nothing has. */
export const freeName = (ontology: Ontology, what: What, stem: string): string => {
  let name = stem
  for (let n = 2; has(ontology, { what, name }); n += 1) name = `${stem}${n}`
  return name
}

/** `renames`, once `from` is called `to`: a name changed twice changed once, one given back did not. */
export const renamedIn = (
  renames: ReadonlyArray<Rename>,
  what: What,
  from: string,
  to: string,
): ReadonlyArray<Rename> => {
  const before = renames.find((one) => one.what === what && one.to === from)
  const first = before?.from ?? from
  const others = renames.filter((one) => one !== before)
  return first === to ? others : [...others, { what, from: first, to }]
}

const edited = (draft: Draft, change: Partial<Ontology>): Draft => ({
  ...draft,
  document: { ...draft.document, ...change },
})

export const addType = (draft: Draft, type: OntologyType): Draft =>
  edited(draft, { types: [...draft.document.types, type] })

export const addRelation = (draft: Draft, relation: OntologyRelation): Draft =>
  edited(draft, { relations: [...draft.document.relations, relation] })

export const setType = (draft: Draft, name: string, change: (type: OntologyType) => OntologyType) =>
  edited(draft, {
    types: draft.document.types.map((one) => (one.name === name ? change(one) : one)),
  })

export const setRelation = (
  draft: Draft,
  name: string,
  change: (relation: OntologyRelation) => OntologyRelation,
): Draft =>
  edited(draft, {
    relations: draft.document.relations.map((one) => (one.name === name ? change(one) : one)),
  })

const endsWith = (ends: ReadonlyArray<string>, from: string, to: string) =>
  ends.map((one) => (one === from ? to : one))

/** Another name for what is picked: the relations follow a type. As it is when the name is taken. */
export const rename = (draft: Draft, { what, name }: Picked, to: string): Draft => {
  if (to === "" || to === name || has(draft.document, { what, name: to })) return draft
  const next =
    what === "relation"
      ? setRelation(draft, name, (one) => ({ ...one, name: to }))
      : edited(
          setType(draft, name, (one) => ({ ...one, name: to })),
          {
            relations: draft.document.relations.map((one) => ({
              ...one,
              from: endsWith(one.from, name, to),
              to: endsWith(one.to, name, to),
            })),
          },
        )
  return { ...next, renames: renamedIn(draft.renames, what, name, to) }
}

/** Without what is picked. A relation that had only this type at one end goes with it. */
export const remove = (draft: Draft, { what, name }: Picked): Draft => {
  const { types, relations } = draft.document
  const renames = draft.renames.filter((one) => one.what !== what || one.to !== name)
  if (what === "relation") {
    return {
      ...edited(draft, { relations: relations.filter((one) => one.name !== name) }),
      renames,
    }
  }
  const without = (ends: ReadonlyArray<string>) => ends.filter((one) => one !== name)
  return {
    ...edited(draft, {
      types: types.filter((one) => one.name !== name),
      relations: relations
        .map((one) => ({ ...one, from: without(one.from), to: without(one.to) }))
        .filter((one, i) => {
          const before = relations[i]
          return (
            (one.from.length > 0 || before?.from.length === 0) &&
            (one.to.length > 0 || before?.to.length === 0)
          )
        }),
    }),
    renames,
  }
}

/** `type` with one more field, a line of text under a free name. */
export const addField = (type: OntologyType): OntologyType => {
  const fields = type.fields ?? []
  let name = "field"
  for (let n = 2; fields.some((one) => one.name === name); n += 1) name = `field${n}`
  return {
    ...type,
    fields: [...fields, { name, type: "string", label: literal(name), description: "" }],
  }
}

/** The kinds of my tools a type comes from: none, and its things are mine. */
export const comesFrom = (type: OntologyType, kinds: ReadonlyArray<string>): OntologyType => {
  const { from: _from, ...rest } = type
  return kinds.length === 0 ? rest : { ...rest, from: kinds }
}

/** The name of what is suggested, and whether the ontology has it already. */
export const suggestedOf = (suggestion: Suggestion): Picked | null =>
  suggestion.type !== null
    ? { what: "type", name: suggestion.type.name }
    : suggestion.relation !== null
      ? { what: "relation", name: suggestion.relation.name }
      : null

export const take = (draft: Draft, { type, relation }: Suggestion): Draft => {
  const typed = type === null ? draft : addType(draft, type)
  return relation === null ? typed : addRelation(typed, relation)
}

// ——— What a save changes ———

/** The names that go and those that come, of types or of relations. */
export interface NameChange {
  readonly added: ReadonlyArray<string>
  readonly removed: ReadonlyArray<string>
}

const namesOf = (ontology: Ontology | null, what: What): ReadonlyArray<string> =>
  ontology === null ? [] : listOf(ontology, what).map((one) => one.name)

export const nameChangeOf = (saved: Ontology | null, next: Ontology, what: What): NameChange => {
  const before = namesOf(saved, what)
  const after = namesOf(next, what)
  return {
    added: after.filter((name) => !before.includes(name)),
    removed: before.filter((name) => !after.includes(name)),
  }
}

/**
 * The renames that hold between two ontologies: from a name the first has to one the second has,
 * each once. Something else may have taken the old name since: its things still follow the new one.
 */
export const heldRenames = (
  saved: Ontology | null,
  next: Ontology,
  renames: ReadonlyArray<Rename>,
): ReadonlyArray<Rename> =>
  renames.filter(
    (one, i) =>
      namesOf(saved, one.what).includes(one.from) &&
      namesOf(next, one.what).includes(one.to) &&
      renames.findIndex(
        (other) => other.what === one.what && (other.from === one.from || other.to === one.to),
      ) === i,
  )

/** A name whose things may go by another once it is saved. */
export interface Fate {
  readonly name: string
  /** The name is still there, for something else maybe: the things I say nothing of keep it. */
  readonly stays: boolean
  /** The other names its things may take. */
  readonly choices: ReadonlyArray<string>
}

/**
 * The names a save asks me about: those that go, and those a rename I made (`tracked`) leaves or
 * takes. What is new, or was renamed to, is what they may have become.
 */
export const fatesOf = (
  saved: Ontology | null,
  next: Ontology,
  what: What,
  tracked: ReadonlyArray<Rename>,
): ReadonlyArray<Fate> => {
  const { added, removed } = nameChangeOf(saved, next, what)
  const held = heldRenames(saved, next, tracked).filter((one) => one.what === what)
  const free = namesOf(next, what).filter(
    (name) => added.includes(name) || held.some((one) => one.to === name),
  )
  return namesOf(saved, what).flatMap((name) => {
    const stays = !removed.includes(name)
    return stays && !held.some((one) => one.from === name || one.to === name)
      ? []
      : [{ name, stays, choices: free.filter((one) => one !== name) }]
  })
}

/** The names of what is new, once `renames` hold: a new type may have taken a name that was left. */
export const newNamesOf = (
  saved: Ontology | null,
  next: Ontology,
  what: What,
  renames: ReadonlyArray<Rename>,
): ReadonlyArray<string> => {
  const { added } = nameChangeOf(saved, next, what)
  const own = renames.filter((one) => one.what === what)
  return namesOf(next, what).filter(
    (name) =>
      !own.some((one) => one.to === name) &&
      (added.includes(name) || own.some((one) => one.from === name)),
  )
}

/** What I say became of the name `from`: it is `to` now, or gone (`null`). */
export const became = (
  renames: ReadonlyArray<Rename>,
  what: What,
  from: string,
  to: string | null,
): ReadonlyArray<Rename> => {
  const others = renames.filter(
    (one) => one.what !== what || (one.from !== from && (to === null || one.to !== to)),
  )
  return to === null ? others : [...others, { what, from, to }]
}

// ——— The drawing ———

export const nodeOf = ({ what, name }: Picked): string => `${what}:${name}`

export const pickedOf = (node: string): Picked => {
  const [what, name = ""] = node.split(":")
  return { what: what === "relation" ? "relation" : "type", name }
}

/**
 * The ontology as a graph: a node per type, one per relation between its ends, since the name of a
 * relation is what one reads and picks.
 */
export const drawingOf = (ontology: Ontology) => ({
  types: ontology.types.map((one) => ({
    id: nodeOf({ what: "type", name: one.name }),
    name: one.name,
    ofTools: isOfTools(one),
  })),
  relations: ontology.relations.map((one) => ({
    id: nodeOf({ what: "relation", name: one.name }),
    name: one.name,
    from: one.from,
    to: one.to,
  })),
  edges: ontology.relations.flatMap(({ name, from, to }) =>
    [...new Set([...from, ...to])].map((type) => ({
      source: nodeOf({ what: "relation", name }),
      target: nodeOf({ what: "type", name: type }),
    })),
  ),
})

/** The problems of what is picked, their places from it on: `name`, `fields.0.type`. */
export const issuesOf = (
  ontology: Ontology,
  issues: ReadonlyArray<Issue>,
  { what, name }: Picked,
): ReadonlyArray<Issue> => {
  const index = listOf(ontology, what).findIndex((one) => one.name === name)
  const place = `${what}s.${index}.`
  return issues.flatMap((one) =>
    one.at?.startsWith(place) ? [{ ...one, at: one.at.slice(place.length) }] : [],
  )
}

/** What a problem is about; `null` for one of the whole ontology. */
export const aboutOf = (ontology: Ontology, issue: Issue): Picked | null => {
  const [list, index] = (issue.at ?? "").split(".")
  const what = list === "types" ? "type" : list === "relations" ? "relation" : null
  if (what === null || index === undefined) return null
  const one = listOf(ontology, what)[Number(index)]
  return one === undefined ? null : { what, name: one.name }
}
