import { type FieldModel, OutputSpec } from "@daive/sdk/contracts"
import { Schema } from "effect"

/**
 * The ontology: the types of things that matter in a project and how they relate. It is a file of
 * the project, in git (`<project>/knowledge/ontology.json`); the things themselves are in Neo4j.
 */

export const ONTOLOGY_VERSION = 1

/** The name of a type, as Neo4j writes a label: `Service`, `MergeRequest`. */
export const TYPE_NAME = /^[A-Z][A-Za-z0-9]{0,39}$/
/** The name of a relation, as Neo4j writes one: `AFFECTS`, `FOUND_IN`. */
export const RELATION_NAME = /^[A-Z][A-Z0-9_]{0,39}$/
/** The key of a knowledge base: which things of the database are this project's. */
export const BASE_ID = /^[a-z0-9][a-z0-9-]{2,63}$/

/**
 * A type of things. Without `from`, it is mine: its things are written, by me or by the agent, with
 * `fields`. With `from` (whole names of kinds of targets, `linear.issue`), its things are those of
 * my tools: what they say of themselves is copied, never written, and it has no field of its own.
 */
export const OntologyType = Schema.Struct({
  name: Schema.String,
  /** What one is, in a sentence: Claude reads it to put a thing in the right type. */
  description: Schema.String,
  fields: Schema.optionalKey(Schema.Array(OutputSpec)),
  from: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type OntologyType = typeof OntologyType.Type

/** A relation, from any of the types `from` to any of the types `to`. */
export const OntologyRelation = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  from: Schema.Array(Schema.String),
  to: Schema.Array(Schema.String),
})
export type OntologyRelation = typeof OntologyRelation.Type

/** The file. Its schema takes what a hand may have left wrong: `ontologyIssues` says what is. */
export const Ontology = Schema.Struct({
  version: Schema.Literal(ONTOLOGY_VERSION),
  /** The key of the base (`BASE_ID`), made once and never changed: the team shares it through git. */
  base: Schema.String,
  types: Schema.Array(OntologyType),
  relations: Schema.Array(OntologyRelation),
})
export type Ontology = typeof Ontology.Type

/** What Claude says of a thing of mine it does not agree with: always there, from any type to any. */
export const CONTRADICTS = "CONTRADICTS"

/** The label of every thing Daive wrote in the database: it touches no other node. */
export const THING_LABEL = "DaiveThing"

/** The names a field of mine may not take: what every thing has. */
export const RESERVED_FIELDS = ["title", "text", "summary", "label", "url", "state", "tags", "ref"]
/** What Daive's own properties start with. */
export const RESERVED_PREFIX = "daive_"

export const ONTOLOGY_LIMITS = { types: 60, relations: 120, fields: 30 } as const

export const isOfTools = (type: OntologyType): boolean => (type.from?.length ?? 0) > 0

export const typeNamed = (ontology: Ontology, name: string): OntologyType | undefined =>
  ontology.types.find((one) => one.name === name)

/** The type the targets of `kind` (its whole name) are things of. */
export const typeOfKind = (ontology: Ontology, kind: string): OntologyType | undefined =>
  ontology.types.find((one) => one.from?.includes(kind))

/** Whether a relation `name` may go from a thing of `from` to one of `to`. */
export const relationFits = (ontology: Ontology, name: string, from: string, to: string): boolean =>
  name === CONTRADICTS ||
  ontology.relations.some(
    (one) => one.name === name && one.from.includes(from) && one.to.includes(to),
  )

/** What a field may be: what a property of Neo4j holds, a value of one line or several, or a list of them. */
export const isFieldType = (type: FieldModel): boolean => {
  if (typeof type === "string") return type !== "file"
  if ("choice" in type) return true
  if ("list" in type)
    return typeof type.list === "string" ? type.list !== "file" : "choice" in type.list
  return false
}

/** A new ontology, empty, of the base `base` (`BASE_ID`). */
export const emptyOntology = (base: string): Ontology => ({
  version: ONTOLOGY_VERSION,
  base,
  types: [],
  relations: [],
})

/** A type or a relation that changed its name: its things follow it in the database. */
export const Rename = Schema.Struct({
  what: Schema.Literals(["type", "relation"]),
  from: Schema.String,
  to: Schema.String,
})
export type Rename = typeof Rename.Type
