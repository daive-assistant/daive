import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  fenceUntrusted,
  literal,
  type OperationPreview,
  textOf,
  type Value,
} from "@daive/sdk/contracts"
import type { MadeTool, MadeToolArgs, ToolRun } from "@daive/sdk/server"
import { ToolsMessages } from "../../messages.ts"
import { targetKindsOf, targetParameterOf } from "../../shared/modelView.ts"
import type { ToolEntry } from "../../shared/rpcs.ts"
import { declaredOf, type ToolDocument, toolIdOf } from "../../shared/tool.ts"

/** A tool the sessions are given: its file reads, its script runs, and I accepted it here. */
export interface GivenTool {
  readonly name: string
  readonly document: ToolDocument
  readonly script: MyScript
  readonly made: MadeTool
  /** It acts outside: it says so, or its script declares writes that leave without a card. */
  readonly writes: boolean
  /** Every call asks me. */
  readonly asks: boolean
}

/** What `entry` gives the sessions; `null`: nothing. Pure. */
export const givenOf = (entry: ToolEntry): GivenTool | null => {
  const { document, script } = entry
  if (document === null || script === null) return null
  if (entry.issues.length > 0 || entry.standing !== "accepted") return null
  const declared = declaredOf(document)
  const writes = declared.writes || script.writes.length > 0
  return {
    name: entry.name,
    document,
    script,
    made: { name: entry.name, description: document.description, inputs: entry.parameters },
    writes,
    // A script I did not approve as it is would start as a step of my session: I say yes first.
    asks: writes || declared.confirm || !script.approved,
  }
}

/** What a tool registered as `tool` is: another key is another registration. Pure. */
export const keyOf = ({ document, script, made, writes, asks }: GivenTool): string =>
  JSON.stringify([
    made,
    { ...document, group: undefined },
    writes,
    asks,
    script.digest,
    script.approved,
    script.bindings,
  ])

/** What the model reads when it calls a tool whose script changed under it. */
export const CHANGED_SINCE =
  "The script behind this tool changed and the person has not approved it yet. Nothing ran. " +
  "Tell them: they can read the change in Daive, under Scripts, then you can call this tool again."

/** What the model reads when the tool is no longer there. */
export const GONE = "This tool is no longer available. Nothing ran."

/**
 * Whether a call goes on, its script read again as `now`: one that changed since the tool was
 * given (its folder has another digest) and that I have not approved runs nothing. Pure.
 */
export const stillSame = (given: GivenTool, now: MyScript | undefined): string | null => {
  if (now === undefined) return GONE
  return now.digest !== given.script.digest && !now.approved ? CHANGED_SINCE : null
}

/** A call's arguments: the reference of the target it names, and what the script takes. Pure. */
export const splitArgs = (
  script: MyScript,
  args: MadeToolArgs,
): { readonly target: string | null; readonly inputs: Readonly<Record<string, Value>> } => {
  const parameter = targetParameterOf(script)
  if (parameter === null) return { target: null, inputs: args }
  const { [parameter]: named, ...inputs } = args
  return { target: typeof named === "string" && named.trim() !== "" ? named : null, inputs }
}

/** What the model reads when `text` names no target of the script, or several. */
export const targetNotOne = (text: string, script: MyScript): string =>
  `"${text}" does not name exactly one target this tool works on (${targetKindsOf(script).join(", ")}): ` +
  "give its reference or its URL."

/** The card of a call: the tool's label, what Claude gives it, why it asks. Pure. */
export const previewOf = (given: GivenTool, args: MadeToolArgs): OperationPreview => ({
  operation: toolIdOf(given.name),
  label: literal(given.document.label),
  target: null,
  text: null,
  facts: [
    ...(given.script.approved
      ? []
      : [{ label: ToolsMessages.text("card.unapproved"), value: given.script.name }]),
    ...given.made.inputs.flatMap((input) => {
      const value = args[input.name]
      return value === undefined || value === null
        ? []
        : [{ label: literal(input.name), value: textOf(value) }]
    }),
    // What my yes lets leave: the script's declared writes ask nothing more once it is approved.
    ...(given.script.approved && given.script.writes.length > 0
      ? [
          {
            label: ToolsMessages.text("card.writes"),
            value: given.script.writes.map((one) => one.function).join(", "),
          },
        ]
      : []),
  ],
})

/**
 * What the model reads of the end of a call: the run as the core gives it, already fenced when it
 * read outside text; fenced here too when the tool says that what it gives back was written
 * outside. Pure.
 */
export const answerOf = (
  given: GivenTool,
  end: Pick<ToolRun, "forModel" | "readOutside" | "status">,
): Readonly<Record<string, unknown>> =>
  declaredOf(given.document).outside && !end.readOutside
    ? { status: end.status, data: fenceUntrusted(JSON.stringify(end.forModel), "outside") }
    : end.forModel
