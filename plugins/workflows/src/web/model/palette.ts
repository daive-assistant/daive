import { type CatalogSnapshot, subjectKey, type Text } from "@daive/sdk/contracts"
import type { FlowPickItem } from "@daive/sdk/ui"
import { WorkflowsMessages } from "../../messages.ts"
import type { Step, StepKind, WorkflowDocument } from "../../shared/document.ts"
import type { CardLook } from "../components/canvasNodes.ts"
import { newStep } from "./edit.ts"

/**
 * What the editor's « Add a node » lists: my actions, the blocks, what waits for me or for a time,
 * the plugins' functions, and my events to record; and the step each one makes. Pure.
 */

const ACTION = "action:"
const FUNCTION = "function:"
const EVENT = "event:"
const KIND = "kind:"

const LOGIC = ["code", "event", "if", "parallel", "each", "repeat"] as const
const WAITS = ["ask", "wait"] as const

export const paletteOf = (
  catalog: CatalogSnapshot,
  text: (text: Text) => string,
  lookOf: (kind: StepKind, step?: Step) => CardLook,
): ReadonlyArray<FlowPickItem> => {
  const t = WorkflowsMessages.text
  const kinds = (group: Text, all: ReadonlyArray<(typeof LOGIC | typeof WAITS)[number]>) =>
    all.map(
      (kind): FlowPickItem => ({
        type: `${KIND}${kind}`,
        label: text(t(`step.${kind}`)),
        description: text(t(`add.${kind}`)),
        group: text(group),
        ...lookOf(kind),
        keywords: kind,
      }),
    )
  return [
    ...catalog.launchables.map((one): FlowPickItem => {
      const action = subjectKey(one.subject)
      return {
        type: `${ACTION}${action}`,
        label: text(one.label),
        description: one.description === null ? action : text(one.description),
        group: text(t("add.actions")),
        ...lookOf("action", { id: "a", kind: "action", action }),
        keywords: action,
      }
    }),
    ...kinds(t("add.logic"), LOGIC),
    ...kinds(t("add.me"), WAITS),
    ...catalog.functions.map(
      (one): FlowPickItem => ({
        type: `${FUNCTION}${one.id}`,
        label: text(one.label),
        description: one.description,
        group: text(t("add.functions")),
        ...lookOf("function"),
        keywords: one.id,
      }),
    ),
    ...(catalog.events ?? []).map(
      (one): FlowPickItem => ({
        type: `${EVENT}${one.name}`,
        label: text(one.label),
        description: one.description,
        group: text(t("add.events")),
        ...lookOf("event"),
        keywords: one.name,
      }),
    ),
  ]
}

/**
 * The step an item of the palette makes, its id free in `document`: an action, a function or
 * an event is named after what it calls. `null` for a type the palette does not list.
 */
export const stepOfType = (
  document: WorkflowDocument,
  type: string,
  label: string,
): Step | null => {
  if (type.startsWith(ACTION)) {
    const action = type.slice(ACTION.length)
    const step = newStep(document, "action", action.slice(action.indexOf(":") + 1))
    return { ...step, label, action } as Step
  }
  if (type.startsWith(FUNCTION)) {
    const id = type.slice(FUNCTION.length)
    const step = newStep(document, "function", id.slice(id.indexOf(".") + 1).replaceAll("_", "-"))
    return { ...step, label, function: id } as Step
  }
  if (type.startsWith(EVENT)) {
    const event = type.slice(EVENT.length)
    const step = newStep(
      document,
      "event",
      event.slice(event.indexOf(".") + 1).replaceAll("_", "-"),
    )
    return { ...step, label, event } as Step
  }
  const kind = [...LOGIC, ...WAITS].find((one) => `${KIND}${one}` === type)
  return kind === undefined ? null : newStep(document, kind)
}
