import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import type {
  AloneSight,
  EventKind,
  RuleScalar,
  TargetLookup,
  TargetRef,
} from "../contracts/index.ts"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/**
 * The kind of target whose id the field `field` of the events `on` holds (`EventKind.ids`), when all
 * of them say the same one; `null` otherwise, and while one is not known.
 */
export const idKindOf = (
  kinds: ReadonlyArray<EventKind> | null,
  on: ReadonlyArray<string>,
  field: string,
): string | null => {
  const said = new Set(
    on.map((name) => kinds?.find((one) => one.name === name)?.ids?.[field] ?? null),
  )
  const [kind = null] = said
  return said.size === 1 ? kind : null
}

/** The targets the conditions of `sight` name by their id, each once, in one order. Pure. */
export const namedIn = (
  kinds: ReadonlyArray<EventKind> | null,
  sight: Pick<AloneSight, "on" | "where" | "whereOn">,
): ReadonlyArray<TargetRef> => {
  const refs = new Map<string, TargetRef>()
  const read = (on: ReadonlyArray<string>, where: Readonly<Record<string, RuleScalar>>) => {
    for (const [field, id] of Object.entries(where)) {
      const kind = idKindOf(kinds, on, field)
      if (kind !== null && typeof id === "string") refs.set(`${kind}:${id}`, { kind, id })
    }
  }
  read(sight.on, sight.where)
  for (const [event, where] of Object.entries(sight.whereOn)) read([event], where)
  return [...refs.entries()].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([, ref]) => ref)
}

type LookupsAtom = Atom.Atom<AsyncResult.AsyncResult<ReadonlyArray<TargetLookup>, unknown>>

const lookupsAtom = Atom.family(
  (key: string): LookupsAtom =>
    watchAtom(DaiveClient, "WatchTargets", { refs: JSON.parse(key) as ReadonlyArray<TargetRef> }),
)

const NONE: LookupsAtom = Atom.make(AsyncResult.initial<ReadonlyArray<TargetLookup>, unknown>())

/**
 * The label of each target the conditions of `sight` name by its id (`#incidents`), followed live:
 * `null` for an id that names none, for a target gone, and until it is read.
 */
export const useIdNames = (
  kinds: ReadonlyArray<EventKind> | null,
  sight: Pick<AloneSight, "on" | "where" | "whereOn">,
): ((on: ReadonlyArray<string>, field: string, value: RuleScalar) => string | null) => {
  const refs = namedIn(kinds, sight)
  const read = useAtomValue(refs.length === 0 ? NONE : lookupsAtom(JSON.stringify(refs)))
  const lookups = AsyncResult.isSuccess(read) ? read.value : []
  return (on, field, value) => {
    const kind = idKindOf(kinds, on, field)
    if (kind === null) return null
    for (const one of lookups) {
      if (one._tag !== "Found") continue
      const { ref, label } = one.snapshot
      if (ref.kind === kind && ref.id === value) return label
    }
    return null
  }
}
