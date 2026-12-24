import {
  type FieldType,
  guessedLabelOf,
  isRecordType,
  type RecordType,
  type RelationItem,
  type TargetRef,
  type Value,
} from "@daive/sdk/contracts"
import { useRelated } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { createContext, type ReactNode, useContext, useMemo } from "react"
import { type Item, lineOf, type Values } from "../../shared/items.ts"
import { type Related, refsIn, type Shapes, widened, widenedItem } from "../../shared/paths.ts"
import { shapesAtom } from "../data/atoms.ts"

type Find = (ref: TargetRef) => RelationItem | null

/** The items the values shown point to, as they are now. */
const Found = createContext<Find>(() => null)

export const useFound = (): Find => useContext(Found)

/** What an object is called, by the field its schema says. */
export const useCalled = (): ((type: FieldType, value: Value) => string) => {
  const shapes = useAtomValue(shapesAtom)
  return (type, value) => {
    if (!isRecordType(type)) return lineOf(value, type)
    const label =
      (type.named === undefined ? null : shapes.get(type.named)?.label) ?? guessedLabelOf(type)
    return (
      (label === null ? "" : lineOf((value as Values)[label], type.record[label])) ||
      lineOf(value, type)
    )
  }
}

const NOTHING: Related = () => null

/**
 * `items` with what `paths` lead to in them, in the items they point to: `children` gets the type
 * and the items that hold both, to show them alike.
 */
export const WithRelated = ({
  type,
  shapes,
  paths,
  items,
  children,
}: {
  readonly type: RecordType
  readonly shapes: Shapes
  /** The fields and the paths shown. */
  readonly paths: ReadonlyArray<string>
  readonly items: ReadonlyArray<Item>
  readonly children: (type: RecordType, items: ReadonlyArray<Item>) => ReactNode
}) => {
  const wide = useMemo(() => widened(type, paths, shapes), [type, paths, shapes])
  const near = useRelated(refsIn(items, paths, NOTHING))
  // A path may go through two relations: what the first ones hold says which the second ones are.
  const far = useRelated(refsIn(items, paths, (ref) => near(ref)?.values ?? null))
  const find: Find = (ref) => far(ref) ?? near(ref)
  return (
    <Found value={find}>
      {children(
        wide,
        items.map((item) => widenedItem(item, type, wide, (ref) => find(ref)?.values ?? null)),
      )}
    </Found>
  )
}
