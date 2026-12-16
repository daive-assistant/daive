import { Schema } from "effect"

/**
 * One thing a plugin keeps in its store, by reference: what an event happened to, what a
 * notification is about. `kind` is whole, `<plugin>.<kind>` (`forge.merge_request`), so that it
 * means the same thing outside the plugin; `id` is the row's id, stable at its source, as text.
 */
export const EntityRef = Schema.Struct({ kind: Schema.String, id: Schema.String })
export type EntityRef = typeof EntityRef.Type

/** The whole name of a kind a plugin declares in its store: `<plugin>.<kind>`. */
export const entityKindOf = (plugin: string, kind: string): string => `${plugin}.${kind}`

/** The reference of the row `id` of the kind `kind` the plugin `plugin` declares. */
export const entityRefOf = (plugin: string, kind: string, id: string | number): EntityRef => ({
  kind: entityKindOf(plugin, kind),
  id: String(id),
})

/** `<kind>:<id>`: the key of an entity in maps and lists. */
export const entityKey = (ref: EntityRef): string => `${ref.kind}:${ref.id}`

/** The inverse of `entityKey`: split on the first `:` (a kind has none; an id may). */
export const parseEntityKey = (key: string): EntityRef | null => {
  const at = key.indexOf(":")
  if (at <= 0 || at === key.length - 1) return null
  return { kind: key.slice(0, at), id: key.slice(at + 1) }
}
