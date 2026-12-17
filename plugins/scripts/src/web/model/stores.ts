import type {
  DeclaredField,
  DeclaredKind,
  DeclaredSource,
  DeclaredStore,
} from "@daive/sdk/contracts"
import { STORE_EXPORT } from "../../shared/rpcs.ts"

/**
 * The stores of the plugins as the functions panel tells them: each kind of row with its fields,
 * the data sources that hold it, and the read a click inserts, as `daive:<plugin>` exports them
 * (`store.<kind>.rows(…)`). Pure.
 */

/** `gitlab.merge_request` → `merge_request`: what the module names it by. */
export const localOf = (whole: string): string => whole.slice(whole.indexOf(".") + 1)

/** A field as the panel writes it: its type, or the kind whose row's id it holds (`→ project`). */
export const fieldTypeOf = (field: DeclaredField): string =>
  typeof field === "object" ? `→ ${localOf(field.ref)}` : field

/**
 * The data sources that hold rows of `kind`: those that read it, or read the kind of row that owns
 * it (a merge request's discussions come with it).
 */
export const sourcesOf = (
  store: DeclaredStore,
  kind: DeclaredKind,
): ReadonlyArray<DeclaredSource> => {
  const owner = Object.values(kind.fields).find(
    (field) => typeof field === "object" && field.owner === true,
  )
  const read = typeof owner === "object" ? owner.ref : kind.kind
  return store.sources.filter((one) => one.kinds.includes(read))
}

/** The kind of `store` its module names `local` (`store.<local>`), when it declares one. */
export const kindNamed = (store: DeclaredStore, local: string): DeclaredKind | undefined =>
  store.kinds.find((one) => localOf(one.kind) === local)

/**
 * What a value of `field` is written as in a query, for the reader to replace: a reference holds
 * the id of the row it names, of that kind's type.
 */
const placeholderOf = (store: DeclaredStore, field: DeclaredField): string => {
  const type =
    typeof field === "object"
      ? (store.kinds.find((one) => one.kind === field.ref)?.id ?? "string")
      : field
  return type === "number" ? "0" : type === "boolean" ? "true" : '""'
}

/** The field a read is narrowed by: the first text, else the first of a value, else the first. */
const narrowedBy = (kind: DeclaredKind): readonly [string, DeclaredField] | undefined => {
  const fields = Object.entries(kind.fields)
  return (
    fields.find(([, field]) => field === "string") ??
    fields.find(([, field]) => typeof field !== "object") ??
    fields[0]
  )
}

/** A read of rows, as the panel shows it and as a click inserts it. */
export interface StoreRead {
  /** VS Code's syntax: Tab goes from the field to its value. */
  readonly snippet: string
  /** The same, as it reads once inserted. */
  readonly example: string
  /** The name it needs imported from the plugin's module. */
  readonly imports: string
}

/** The read of the rows of `kind` of `store`, narrowed by one of its fields when it declares one. */
export const storeReadOf = (store: DeclaredStore, kind: DeclaredKind): StoreRead => {
  const call = `await ${STORE_EXPORT}.${localOf(kind.kind)}.rows`
  const narrowed = narrowedBy(kind)
  if (narrowed === undefined) {
    return { snippet: `${call}()$0`, example: `${call}()`, imports: STORE_EXPORT }
  }
  const [name, field] = narrowed
  const value = placeholderOf(store, field)
  return {
    snippet: `${call}({ where: { \${1:${name}}: \${2:${value}} } })$0`,
    example: `${call}({ where: { ${name}: ${value} } })`,
    imports: STORE_EXPORT,
  }
}
