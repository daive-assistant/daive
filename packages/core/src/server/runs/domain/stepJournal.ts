import {
  RunMessages,
  type RunStepHead,
  type RunStepValues,
  StepLine,
  type Text,
} from "@daive/sdk/contracts"
import { Option, Schema } from "effect"

const decodeLine = Schema.decodeUnknownOption(StepLine)

/** What a step journal holds, read from its complete lines. */
export interface JournalRead {
  /** The last head of each key, in the order the keys came. */
  readonly heads: ReadonlyMap<string, RunStepHead>
  /** The bytes its lines of values take, newline included. */
  readonly valuesBytes: number
  /** Why it cannot be read: a line of a version it does not know, or one that is no step. */
  readonly broken: Text | null
}

const encoder = new TextEncoder()

/** The bytes of `line` as written, its newline included. */
export const lineBytes = (line: string): number => encoder.encode(line).length + 1

/**
 * A journal read from `text`, its complete lines only (`text` ends at a newline; the caller drops
 * a truncated last line). The first line it cannot read breaks it: what came before stays. Pure.
 */
export const readJournal = (text: string): JournalRead => {
  const heads = new Map<string, RunStepHead>()
  let valuesBytes = 0
  for (const line of text.split("\n")) {
    if (line === "") continue
    let raw: unknown
    try {
      raw = JSON.parse(line)
    } catch {
      return { heads, valuesBytes, broken: RunMessages.text("steps.unreadable") }
    }
    const version =
      typeof raw === "object" && raw !== null && "v" in raw ? (raw as { v: unknown }).v : undefined
    if (version !== 1) {
      return {
        heads,
        valuesBytes,
        broken: RunMessages.text("steps.unknownVersion", { version: String(version) }),
      }
    }
    const decoded = decodeLine(raw)
    if (Option.isNone(decoded)) {
      return { heads, valuesBytes, broken: RunMessages.text("steps.unreadable") }
    }
    const read = decoded.value
    if ("head" in read) {
      // The last head of a key wins, in the place its key first came.
      heads.set(read.key, read.head)
    } else {
      valuesBytes += lineBytes(line)
    }
  }
  return { heads, valuesBytes, broken: null }
}

/** The values of the step `key` in `text`: the last line of each side wins. Pure. */
export const valuesIn = (text: string, key: string): RunStepValues => {
  let inputs: RunStepValues["inputs"]
  let outputs: RunStepValues["outputs"]
  for (const line of text.split("\n")) {
    // Most lines are heads, or another key's: read only those that may be this key's values.
    if (line === "" || !line.includes('"values"')) continue
    let raw: unknown
    try {
      raw = JSON.parse(line)
    } catch {
      continue
    }
    const decoded = decodeLine(raw)
    if (Option.isNone(decoded)) continue
    const read = decoded.value
    if (read.key !== key || !("values" in read)) continue
    if (read.values.inputs !== undefined) inputs = read.values.inputs
    if (read.values.outputs !== undefined) outputs = read.values.outputs
  }
  return {
    ...(inputs === undefined ? {} : { inputs }),
    ...(outputs === undefined ? {} : { outputs }),
  }
}
