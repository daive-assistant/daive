import type { EventKind, RecordFieldType } from "../contracts/index.ts"

/**
 * Where a kind of event comes from, as the person thinks of it: the kind of entity it
 * happens to, the plugin that declares it, Daive's runs, its sessions, the rest of Daive, or my own
 * events (`custom.*`).
 */
export type EventKindSource =
  | { readonly _tag: "Target"; readonly kind: string }
  | { readonly _tag: "Plugin"; readonly plugin: string }
  | { readonly _tag: "Runs" }
  | { readonly _tag: "Sessions" }
  | { readonly _tag: "Daive" }
  | { readonly _tag: "Custom" }

/**
 * The source of `kind`: mine first (a kind I declared stays with my events even when it names a
 * kind of entity), then its entity's kind, else who declares it. Pure.
 */
export const eventSourceOf = (kind: EventKind): EventKindSource => {
  if (kind.owner === "custom") return { _tag: "Custom" }
  if (kind.entity !== undefined) return { _tag: "Target", kind: kind.entity }
  if (kind.owner === "core") {
    const segment = kind.name.split(".")[1]
    return segment === "run"
      ? { _tag: "Runs" }
      : segment === "session"
        ? { _tag: "Sessions" }
        : { _tag: "Daive" }
  }
  return { _tag: "Plugin", plugin: kind.owner }
}

/** A source's key: one group per key. Pure. */
export const eventSourceKeyOf = (source: EventKindSource): string => {
  switch (source._tag) {
    case "Target":
      return `target:${source.kind}`
    case "Plugin":
      return `plugin:${source.plugin}`
    case "Runs":
      return "runs"
    case "Sessions":
      return "sessions"
    case "Daive":
      return "daive"
    case "Custom":
      return "custom"
  }
}

/** The order the groups come in: targets, then plugins, then Daive's own, then mine. */
const RANK: Readonly<Record<EventKindSource["_tag"], number>> = {
  Target: 0,
  Plugin: 1,
  Runs: 2,
  Sessions: 3,
  Daive: 4,
  Custom: 5,
}

/** A group of the event picker: its source and its kinds, in the order Daive declares them. */
export interface EventKindGroup {
  readonly id: string
  readonly source: EventKindSource
  readonly kinds: ReadonlyArray<EventKind>
}

/**
 * The kinds of event grouped by source: the groups of target kinds first, in the order their first
 * kind comes, then the plugins', Daive's runs, its sessions, the rest of Daive, and mine last. Pure.
 */
export const eventGroupsOf = (kinds: ReadonlyArray<EventKind>): ReadonlyArray<EventKindGroup> => {
  const groups = new Map<string, { source: EventKindSource; kinds: Array<EventKind> }>()
  for (const kind of kinds) {
    const source = eventSourceOf(kind)
    const id = eventSourceKeyOf(source)
    const group = groups.get(id)
    if (group === undefined) groups.set(id, { source, kinds: [kind] })
    else group.kinds.push(kind)
  }
  return [...groups.entries()]
    .map(([id, group]) => ({ id, source: group.source, kinds: group.kinds }))
    .toSorted((a, b) => RANK[a.source._tag] - RANK[b.source._tag])
}

/** A field's type, as the picker says it in words. */
export type EventTypeWord =
  | "text"
  | "number"
  | "boolean"
  | "choice"
  | "list"
  | "target"
  | "date"
  | "file"

/** The word of a field's type: every text type is "text". Pure. */
export const eventTypeWordOf = (type: RecordFieldType): EventTypeWord => {
  if (typeof type === "string") {
    return type === "number" || type === "boolean" || type === "date" || type === "file"
      ? type
      : "text"
  }
  if ("list" in type) return "list"
  return "choice" in type ? "choice" : "target"
}

/** The fields of a kind's data, each with its type in words, in the order it declares them. Pure. */
export const eventFieldsOf = (
  kind: EventKind,
): ReadonlyArray<{ readonly name: string; readonly type: EventTypeWord }> =>
  Object.entries(kind.data.record).map(([name, type]) => ({ name, type: eventTypeWordOf(type) }))
