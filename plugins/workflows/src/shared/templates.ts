import type { Text } from "@daive/sdk/i18n"
import type { WorkflowDocument } from "./document.ts"

/** A workflow to start a bench from (`New ▾`): its words, and the document it gives. */
export interface WorkflowTemplate {
  readonly id: string
  readonly label: Text
  readonly description: Text
  readonly document: WorkflowDocument
}

/** The templates `New ▾` offers, in order. */
export const TEMPLATES: ReadonlyArray<WorkflowTemplate> = []

/** The template `id`; `undefined` when there is none. */
export const templateOf = (id: string): WorkflowTemplate | undefined =>
  TEMPLATES.find((one) => one.id === id)
