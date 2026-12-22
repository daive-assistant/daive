import { parseSubjectKey } from "@daive/sdk/contracts"
import { useText } from "@daive/sdk/i18n/react"
import type { FlowEdge, FlowFrame, FlowNode } from "@daive/sdk/ui"
import { catalogAtom, type SubjectLook, useSubjectLook } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useMemo } from "react"
import type { Step } from "../../shared/document.ts"
import { type Graph, type GraphNode, titleOf } from "../model/graph.ts"
import { CARD_LOOKS } from "./looks.ts"

export type CardLook = SubjectLook

/**
 * How a card looks: by its kind; a step that launches an action, as that action looks
 * everywhere (the icon and color I picked, else its kind's).
 */
export const useCardLook = (): ((kind: GraphNode["kind"], step?: Step | null) => CardLook) => {
  const lookOf = useSubjectLook()
  return useCallback(
    (kind, step) => {
      const subject = step?.kind === "action" ? parseSubjectKey(step.action) : null
      return subject === null ? CARD_LOOKS[kind] : lookOf(subject)
    },
    [lookOf],
  )
}

/** What a step is called, in words. */
export const useStepTitle = (): ((step: Step) => string) => {
  const text = useText()
  const read = useAtomValue(catalogAtom)
  const catalog = AsyncResult.isSuccess(read) ? read.value : null
  return useCallback((step) => text(titleOf(step, catalog)), [text, catalog])
}

/**
 * The graph as the SDK's canvas draws it, in words. `start`: what the first card says under its
 * name (the target, or that it is launched by itself). In the editor (`edit`), a step's card may
 * be moved and removed, a line takes a card, and a card says how many problems it has.
 */
export const useCanvas = (
  graph: Graph,
  start: { readonly label: string; readonly summary: string },
  edit?: { readonly issues: ReadonlyMap<string, number>; readonly selected: string | null },
) => {
  const text = useText()
  const lookOf = useCardLook()
  const titleIn = useStepTitle()
  const { label, summary } = start
  return useMemo(() => {
    const nodes = graph.nodes.map((node): FlowNode => {
      const first = node.kind === "start"
      const says = node.detail ?? node.summary
      return {
        id: node.id,
        ...lookOf(node.kind, node.step),
        label: first ? label : node.step === null ? text(node.title) : titleIn(node.step),
        summary: first ? summary : says === null ? undefined : text(says),
        exits: node.exits.map((exit) => ({
          id: exit.id,
          ...(exit.label === null ? {} : { label: text(exit.label) }),
        })),
        hasInput: !first,
        ...(first ? { shape: "start" as const } : {}),
        position: node.position,
        status: node.status,
        mark:
          node.mark === null ? undefined : { label: text(node.mark.text), tone: node.mark.tone },
        deletable: edit !== undefined && node.step !== null,
        ...(edit === undefined ? {} : { issues: edit.issues.get(node.id) ?? 0 }),
      }
    })
    const edges = graph.edges.map(
      (edge): FlowEdge => ({
        id: edge.id,
        source: edge.source,
        exit: edge.exit,
        target: edge.target,
        route: edge.route,
        taken: edge.taken,
        insert: edit !== undefined,
      }),
    )
    const frames = graph.frames.map(
      (frame): FlowFrame => ({
        id: frame.id,
        label: frame.label.map(text).join(" · "),
        nodes: frame.nodes,
        ...lookOf(frame.kind),
        box: frame.box,
        selected: edit?.selected === frame.step,
      }),
    )
    return { nodes, edges, frames }
  }, [graph, label, summary, text, lookOf, titleIn, edit])
}
