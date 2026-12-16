import type { CueArg } from "@daive/sdk/contracts"

/**
 * The form of a cue's arguments, from what the sandbox says of them (`CueInfo.args`): what each
 * control holds, and the arguments `Happen` sends. A text or JSON field holds its text, a number
 * field its number (`null` while empty), a required boolean its switch, an optional boolean or a
 * choice the value of its select (`UNSET` for none, `true` or `false`, a choice by its index).
 */
export type CueFormValues = Readonly<Record<string, unknown>>

/** The value of a select left unset (a select's value is never empty). */
export const UNSET = "unset"

/** What is wrong with a field, by the key of its sentence. */
export type CueFormIssue = "required" | "notANumber" | "notAnInteger" | "notJson"

export type CueFormResult =
  | { readonly ok: true; readonly args: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly issues: Readonly<Record<string, CueFormIssue>> }

/** How a field is drawn: a switch only for a required boolean, which cannot be left unset. */
export const controlOfArg = (arg: CueArg): "text" | "number" | "toggle" | "select" | "json" => {
  switch (arg.kind) {
    case "string":
      return "text"
    case "number":
    case "integer":
      return "number"
    case "boolean":
      return arg.required ? "toggle" : "select"
    case "choice":
      return "select"
    case "json":
      return "json"
  }
}

/** The empty form: nothing typed, a required switch off, a required choice on its first value. */
export const initialValues = (args: ReadonlyArray<CueArg>): CueFormValues =>
  Object.fromEntries(
    args.map((arg) => {
      switch (controlOfArg(arg)) {
        case "number":
          return [arg.name, null]
        case "toggle":
          return [arg.name, false]
        case "select":
          return [arg.name, arg.kind === "choice" && arg.required ? "0" : UNSET]
        default:
          return [arg.name, ""]
      }
    }),
  )

type Read = { readonly value: unknown } | { readonly issue: CueFormIssue } | null

/** What one field gives: a value, an issue, or nothing (left out of the arguments). */
const readArg = (arg: CueArg, raw: unknown): Read => {
  const missing = (): Read => (arg.required ? { issue: "required" } : null)
  switch (controlOfArg(arg)) {
    case "text":
      return typeof raw === "string" && raw !== "" ? { value: raw } : missing()
    case "number": {
      if (typeof raw !== "number") return missing()
      if (!Number.isFinite(raw)) return { issue: "notANumber" }
      return arg.kind === "integer" && !Number.isInteger(raw)
        ? { issue: "notAnInteger" }
        : { value: raw }
    }
    case "toggle":
      return { value: raw === true }
    case "select": {
      if (typeof raw !== "string" || raw === "" || raw === UNSET) return missing()
      if (arg.kind === "boolean") return { value: raw === "true" }
      const chosen = arg.choices?.[Number(raw)]
      return chosen === undefined ? missing() : { value: chosen }
    }
    case "json": {
      if (typeof raw !== "string" || raw.trim() === "") return missing()
      try {
        return { value: JSON.parse(raw) as unknown }
      } catch {
        return { issue: "notJson" }
      }
    }
  }
}

/** The arguments `values` give, or what is wrong, by field. */
export const argsFromForm = (args: ReadonlyArray<CueArg>, values: CueFormValues): CueFormResult => {
  const given: Record<string, unknown> = {}
  const issues: Record<string, CueFormIssue> = {}
  for (const arg of args) {
    const read = readArg(arg, values[arg.name])
    if (read === null) continue
    if ("issue" in read) issues[arg.name] = read.issue
    else given[arg.name] = read.value
  }
  return Object.keys(issues).length > 0 ? { ok: false, issues } : { ok: true, args: given }
}

/** The arguments typed as JSON, for a cue the sandbox cannot describe: nothing typed sends none. */
export const argsFromJson = (
  text: string,
): { readonly ok: true; readonly args: unknown } | { readonly ok: false } => {
  if (text.trim() === "") return { ok: true, args: undefined }
  try {
    return { ok: true, args: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}
