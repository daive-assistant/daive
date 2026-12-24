import { type Issue, isRequired, issueOf, type Value, valueIssues } from "@daive/sdk/contracts"
import { KnowledgeMessages as M } from "../messages.ts"
import {
  BASE_ID,
  CONTRADICTS,
  isFieldType,
  isOfTools,
  ONTOLOGY_LIMITS,
  type Ontology,
  type OntologyType,
  RELATION_NAME,
  RESERVED_FIELDS,
  RESERVED_PREFIX,
  relationFits,
  THING_LABEL,
  TYPE_NAME,
  typeNamed,
} from "./ontology.ts"

/** What an ontology, a thing or a relation has wrong, by place. Pure: the editor, the server and Claude read the same. */

const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,59}$/

/** Whether a field holds nothing: then it is not written. */
export const isEmpty = (value: Value | undefined): boolean =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0)

const typeIssues = (type: OntologyType, at: string): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  if (type.name === THING_LABEL) {
    issues.push(issueOf(M.text("ontology.reservedName", { name: type.name }), `${at}.name`))
  } else if (!TYPE_NAME.test(type.name)) {
    issues.push(issueOf(M.text("ontology.typeName"), `${at}.name`))
  }
  if (type.description.trim() === "") {
    issues.push(issueOf(M.text("ontology.noDescription"), `${at}.description`))
  }
  const fields = type.fields ?? []
  if (isOfTools(type) && fields.length > 0) {
    issues.push(issueOf(M.text("ontology.fieldsOfTool"), `${at}.fields`))
  }
  if (fields.length > ONTOLOGY_LIMITS.fields) {
    issues.push(
      issueOf(M.text("ontology.tooMany", { max: ONTOLOGY_LIMITS.fields }), `${at}.fields`),
    )
  }
  fields.forEach((field, i) => {
    const place = `${at}.fields.${i}`
    if (!FIELD_NAME.test(field.name)) {
      issues.push(issueOf(M.text("ontology.fieldName"), `${place}.name`))
    } else if (RESERVED_FIELDS.includes(field.name) || field.name.startsWith(RESERVED_PREFIX)) {
      issues.push(issueOf(M.text("ontology.reservedName", { name: field.name }), `${place}.name`))
    } else if (fields.findIndex((one) => one.name === field.name) !== i) {
      issues.push(issueOf(M.text("ontology.twice", { name: field.name }), `${place}.name`))
    }
    if (!isFieldType(field.type))
      issues.push(issueOf(M.text("ontology.fieldType"), `${place}.type`))
  })
  return issues
}

/** What is wrong with `ontology`; none: it can be saved, and its names can go in a query as they are. */
export const ontologyIssues = (ontology: Ontology): ReadonlyArray<Issue> => {
  const { types, relations } = ontology
  const issues: Array<Issue> = []
  if (!BASE_ID.test(ontology.base)) issues.push(issueOf(M.text("ontology.base"), "base"))
  if (types.length > ONTOLOGY_LIMITS.types) {
    issues.push(issueOf(M.text("ontology.tooMany", { max: ONTOLOGY_LIMITS.types }), "types"))
  }
  if (relations.length > ONTOLOGY_LIMITS.relations) {
    issues.push(
      issueOf(M.text("ontology.tooMany", { max: ONTOLOGY_LIMITS.relations }), "relations"),
    )
  }
  const kinds = new Set<string>()
  types.forEach((type, i) => {
    issues.push(...typeIssues(type, `types.${i}`))
    if (types.findIndex((one) => one.name === type.name) !== i) {
      issues.push(issueOf(M.text("ontology.twice", { name: type.name }), `types.${i}.name`))
    }
    for (const kind of type.from ?? []) {
      if (kinds.has(kind))
        issues.push(issueOf(M.text("ontology.kindTwice", { kind }), `types.${i}.from`))
      kinds.add(kind)
    }
  })
  relations.forEach((relation, i) => {
    const at = `relations.${i}`
    if (relation.name === CONTRADICTS) {
      issues.push(issueOf(M.text("ontology.reservedName", { name: relation.name }), `${at}.name`))
    } else if (!RELATION_NAME.test(relation.name)) {
      issues.push(issueOf(M.text("ontology.relationName"), `${at}.name`))
    }
    if (relations.findIndex((one) => one.name === relation.name) !== i) {
      issues.push(issueOf(M.text("ontology.twice", { name: relation.name }), `${at}.name`))
    }
    if (relation.description.trim() === "") {
      issues.push(issueOf(M.text("ontology.noDescription"), `${at}.description`))
    }
    for (const side of ["from", "to"] as const) {
      if (relation[side].length === 0)
        issues.push(issueOf(M.text("ontology.noEnds"), `${at}.${side}`))
      for (const name of relation[side]) {
        if (typeNamed(ontology, name) === undefined) {
          issues.push(issueOf(M.text("ontology.unknownType", { name }), `${at}.${side}`))
        }
      }
    }
  })
  return issues
}

/** What a thing says that the ontology judges. */
export interface Judged {
  readonly type: string
  readonly title: string
  readonly fields: Readonly<Record<string, Value>>
  /** Whether it is the copy of a thing of my tools; `false`: it was written here. */
  readonly ofTool?: boolean
}

/** What does not fit in a thing the base holds, of any type. */
export const thingIssues = (ontology: Ontology, thing: Judged): ReadonlyArray<Issue> => {
  const type = typeNamed(ontology, thing.type)
  if (type === undefined)
    return [issueOf(M.text("thing.unknownType", { type: thing.type }), "type")]
  if (isOfTools(type)) {
    return thing.ofTool === false
      ? [issueOf(M.text("thing.ofTool", { type: type.name }), "type")]
      : []
  }
  const issues: Array<Issue> = []
  if (thing.title.trim() === "") issues.push(issueOf(M.text("thing.noTitle"), "title"))
  const specs = type.fields ?? []
  for (const field of Object.keys(thing.fields)) {
    if (!specs.some((one) => one.name === field)) {
      issues.push(
        issueOf(M.text("thing.unknownField", { field, type: type.name }), `fields.${field}`),
      )
    }
  }
  for (const spec of specs) {
    const value = Object.hasOwn(thing.fields, spec.name) ? thing.fields[spec.name] : undefined
    if (value === undefined || isEmpty(value)) {
      if (isRequired(spec)) {
        issues.push(
          issueOf(M.text("thing.missingField", { field: spec.name }), `fields.${spec.name}`),
        )
      }
    } else if (valueIssues(spec.type, value).length > 0) {
      issues.push(issueOf(M.text("thing.badField", { field: spec.name }), `fields.${spec.name}`))
    }
  }
  return issues
}

/** What forbids writing `thing` here: what does not fit, a type that comes from my tools included. */
export const writtenIssues = (ontology: Ontology, thing: Judged): ReadonlyArray<Issue> =>
  thingIssues(ontology, { ...thing, ofTool: false })

/** What does not fit in a relation between a thing of type `from` and one of type `to`. */
export const relationIssues = (
  ontology: Ontology,
  relation: { readonly name: string; readonly from: string; readonly to: string },
): ReadonlyArray<Issue> => {
  const { name, from, to } = relation
  if (relationFits(ontology, name, from, to)) return []
  return ontology.relations.some((one) => one.name === name)
    ? [issueOf(M.text("relation.badEnds", { name, from, to }))]
    : [issueOf(M.text("relation.unknown", { name }))]
}
