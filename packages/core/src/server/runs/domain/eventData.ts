import { dataBytes, EVENT_LIMITS, type EventData, type Value } from "@daive/sdk/contracts"

/** How large a value reads: a text's characters, anything else its JSON's. */
const sizeOf = (value: Value): number =>
  typeof value === "string" ? value.length : JSON.stringify(value).length

/** `chars`' first `count` characters (a pair of surrogates is never split), marked as cut. */
const startOf = (chars: ReadonlyArray<string>, count: number): string =>
  `${chars.slice(0, count).join("")}…`

const isRecord = (value: Value): value is { readonly [key: string]: Value } =>
  value !== null && typeof value === "object" && !Array.isArray(value)

/** The smallest a value is cut to: a text to its mark, a list to no item, a record field by field. */
const smallestOf = (value: Value): Value => {
  if (typeof value === "string") return startOf([], 0)
  if (Array.isArray(value)) return []
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, smallestOf(one)]))
  }
  return value
}

/** The longest of `0..high` that `fits` (`0` fits): found by halving. */
const longest = (high: number, fits: (count: number) => boolean): number => {
  let low = 0
  let top = high
  while (low < top) {
    const middle = Math.ceil((low + top) / 2)
    if (fits(middle)) low = middle
    else top = middle - 1
  }
  return low
}

/**
 * The largest cut of `value` that `fits` (which judges it in its place), its smallest when none
 * does. Its shape is kept, so that its kind still reads it: a text keeps its start, a list its
 * first items, each whole (never its JSON as a text), a record each of its fields cut, its largest
 * first; a number, a yes or no and `null` stay. Nothing beyond `max` is ever looked at.
 */
const cutToFit = (value: Value, fits: (candidate: Value) => boolean, max: number): Value => {
  if (fits(value)) return value
  const smallest = smallestOf(value)
  if (!fits(smallest)) return smallest
  if (typeof value === "string") {
    const chars = [...value.slice(0, max + 1)]
    return startOf(
      chars,
      longest(chars.length, (count) => fits(startOf(chars, count))),
    )
  }
  if (Array.isArray(value)) {
    const items = value.slice(0, max + 1)
    return items.slice(
      0,
      longest(items.length, (count) => fits(items.slice(0, count))),
    )
  }
  if (isRecord(value)) {
    const cut: Record<string, Value> = { ...value }
    const largest = Object.entries(value)
      .map(([name, one]) => ({ name, size: sizeOf(one) }))
      .sort((a, b) => b.size - a.size)
    for (const { name } of largest) {
      if (fits(cut)) break
      cut[name] = cutToFit(
        value[name] as Value,
        (candidate) => fits({ ...cut, [name]: candidate }),
        max,
      )
    }
    return cut
  }
  return value
}

/**
 * What a scrubbed text may gain over its own size: a secret of six characters becomes a mark of
 * nine bytes. The data of a run's event is cut to the limit less this, so that the events' own
 * scrubbing never takes it over.
 */
export const SCRUB_MARGIN = 256

/**
 * `data` within `max` bytes of JSON: as it is when it fits. Otherwise its largest values are cut,
 * one after the other until it fits, each keeping its shape (`cutToFit`: a text its start, a list
 * its first items, a record its fields cut), and it says `truncated: true`: a reader who wants the
 * whole reads it where it is kept (the run). Its kind still reads it: a list stays a list.
 */
export const fitData = (
  data: EventData,
  max: number = EVENT_LIMITS.dataBytes - SCRUB_MARGIN,
): EventData => {
  if (dataBytes(data) <= max) return data
  return cutToFit(
    { ...data, truncated: true },
    (candidate) => dataBytes(candidate as EventData) <= max,
    max,
  ) as EventData
}
