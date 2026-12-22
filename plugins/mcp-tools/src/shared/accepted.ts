import { fingerprint, type InputSpec, type Value } from "@daive/sdk/contracts"
import { Schema } from "effect"
import type { ToolDocument } from "./tool.ts"

/**
 * Which tools I accepted on this machine. A tool lives in git: a colleague's arrives by `git pull`,
 * and its words would be read by every session. So a tool is given to sessions only as I accepted
 * it here: promoted, saved, or said yes to on its page. Pure.
 */

/** The file of the plugin's data that keeps them, never in git. */
export const ACCEPTED_FILE = "accepted.json"
export const ACCEPTED_VERSION = 1

/** What I accepted of a tool: its definition, and what the model read of its script's inputs. */
export const Acceptance = Schema.Struct({
  definition: Schema.String,
  parameters: Schema.String,
  at: Schema.Number,
})
export type Acceptance = typeof Acceptance.Type

export const AcceptedFile = Schema.Struct({
  version: Schema.Literal(ACCEPTED_VERSION),
  tools: Schema.Record(Schema.String, Acceptance),
})
export type AcceptedFile = typeof AcceptedFile.Type

/** What an acceptance is measured against: a tool as it reads now. */
export interface Sight {
  readonly definition: string
  readonly parameters: string
}

/** The sight of a tool. Its group is mine to sort by: another one is the same tool. */
export const sightOf = (document: ToolDocument, parameters: ReadonlyArray<InputSpec>): Sight => {
  const { group: _group, ...definition } = document
  return {
    definition: fingerprint(definition as Value),
    parameters: fingerprint(parameters as unknown as Value),
  }
}

/** Where a tool stands: `new`, never accepted here; `changed`, not as I accepted it. */
export const Standing = Schema.Literals(["accepted", "changed", "new"])
export type Standing = typeof Standing.Type

/**
 * Where the tool that reads as `sight` stands. The inputs of a script I approved are mine: I saw
 * them there, and they change nothing here.
 */
export const standingOf = (
  accepted: Acceptance | undefined,
  sight: Sight,
  scriptApproved: boolean,
): Standing => {
  if (accepted === undefined) return "new"
  if (accepted.definition !== sight.definition) return "changed"
  return accepted.parameters === sight.parameters || scriptApproved ? "accepted" : "changed"
}
