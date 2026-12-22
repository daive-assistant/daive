import type { Value } from "@daive/sdk/contracts"
import { Diff, diffHunks } from "@daive/sdk/ui"
import { useMemo } from "react"

const written = (value: Value): string =>
  typeof value === "string" ? value : JSON.stringify(value, null, 2)

/** A list one item per line, with no comma that a new item would move; any other value whole. */
const linesOf = (value: Value): string =>
  `${Array.isArray(value) ? value.map(written).join("\n") : written(value)}\n`

/** What changed from one value to another, line by line. */
const ValueDiff = ({ before, after }: { readonly before: Value; readonly after: Value }) => {
  const hunks = useMemo(() => diffHunks(linesOf(before), linesOf(after)), [before, after])
  return <Diff hunks={hunks} numbered={false} wrap />
}

export default ValueDiff
