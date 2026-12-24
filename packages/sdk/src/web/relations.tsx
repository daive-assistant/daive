import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { useCallback, useRef } from "react"
import {
  isLabelledRef,
  type LabelledRef,
  type RelationItem,
  type TargetRef,
  type Value,
} from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { Combobox, type ComboboxOption, type RelationControlProps } from "../ui/index.ts"
import { DaiveClient } from "./client.ts"
import { SdkWebMessages } from "./messages.ts"
import { watchAtom } from "./watch.ts"

const itemsAtom = DaiveClient.mutation("ListRelationItems")

const keyOf = ({ kind, id }: TargetRef): string => `${kind} ${id}`

/** What is held, by the key the list knows it by; a text I typed before is its own key. */
const heldIn = (value: unknown): ReadonlyArray<readonly [string, LabelledRef | string]> => {
  const all = (Array.isArray(value) ? value : [value]) as ReadonlyArray<Value | undefined>
  return all.flatMap((one): ReadonlyArray<readonly [string, LabelledRef | string]> => {
    if (typeof one === "string") return one.trim() === "" ? [] : [[one, one]]
    return one !== undefined && isLabelledRef(one) ? [[keyOf(one), one]] : []
  })
}

/**
 * The item a relation points to, or its items, picked among those Daive holds by their label, their
 * key, or an address I paste.
 */
export const RelationPicker = ({
  of,
  many,
  value,
  onChange,
  invalid,
  ...ids
}: RelationControlProps) => {
  const t = useT(SdkWebMessages)
  const list = useAtomSet(itemsAtom, { mode: "promise" })
  // Each item seen: what I pick is kept whole, with the label it had.
  const seen = useRef(new Map<string, LabelledRef | string>())
  const held = heldIn(value)
  for (const [key, one] of held) seen.current.set(key, one)
  const options = useCallback(
    async (search: string): Promise<ReadonlyArray<ComboboxOption<string>>> => {
      const found = await list({ payload: { kind: of, search } })
      return found.map(({ ref, label, title }) => {
        const key = keyOf(ref)
        seen.current.set(key, { kind: ref.kind, id: ref.id, label })
        return { value: key, label, ...(title === label ? {} : { description: title }) }
      })
    },
    [list, of],
  )
  const common = {
    ...ids,
    invalid,
    options,
    placeholder: t(many ? "relation.pickMany" : "relation.pick"),
    emptyText: t("relation.none"),
    labelOf: (key: string) => {
      const one = seen.current.get(key)
      return typeof one === "object" ? one.label : key
    },
  }
  const itemOf = (key: string) => seen.current.get(key) ?? key
  return many ? (
    <Combobox
      {...common}
      multiple
      value={held.map(([key]) => key)}
      onChange={(keys) => onChange(keys.map(itemOf))}
    />
  ) : (
    <Combobox
      {...common}
      value={held[0]?.[0] ?? null}
      onChange={(key) => onChange(key === null ? null : itemOf(key))}
    />
  )
}

type Related = Atom.Atom<AsyncResult.AsyncResult<ReadonlyArray<RelationItem>, unknown>>

const relatedAtom = Atom.family(
  (key: string): Related =>
    watchAtom(DaiveClient, "WatchRelationItems", {
      refs: JSON.parse(key) as ReadonlyArray<TargetRef>,
    }),
)

const NONE: Related = Atom.make(AsyncResult.initial<ReadonlyArray<RelationItem>, unknown>())

/**
 * The items `refs` point to, followed live: what each holds now, `null` for one that is gone, not
 * held or not read yet.
 */
export const useRelated = (
  refs: ReadonlyArray<TargetRef>,
): ((ref: TargetRef) => RelationItem | null) => {
  const asked = [...new Map(refs.map(({ kind, id }) => [`${kind} ${id}`, { kind, id }])).entries()]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([, ref]) => ref)
  const read = useAtomValue(asked.length === 0 ? NONE : relatedAtom(JSON.stringify(asked)))
  // What was read last stays while another list of them is: a page of a list does not blink.
  const last = useRef<ReadonlyArray<RelationItem>>([])
  if (AsyncResult.isSuccess(read)) last.current = read.value
  const items = new Map(last.current.map((one) => [keyOf(one.target.ref), one]))
  return (ref) => items.get(keyOf(ref)) ?? null
}
