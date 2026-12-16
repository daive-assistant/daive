import { Bot, CircleCheck, FileCode, GitBranch, ListChecks, Play, Repeat } from "lucide-react"
import { useState } from "react"
import {
  CodeField,
  FlowCanvas,
  type FlowEdge,
  type FlowNode,
  type FlowPickItem,
  ReferenceField,
  Section,
  type XY,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"

/** A small graph: a start, a form, a condition with two exits, a loop of a script, an end. */
const useSample = () => {
  const t = useT(MoreGalleryMessages)
  const nodes: ReadonlyArray<FlowNode> = [
    {
      id: "start",
      icon: Play,
      tint: "violet",
      label: t("flowStart"),
      exits: [{ id: "next" }],
      hasInput: false,
      shape: "start",
    },
    {
      id: "ask",
      icon: ListChecks,
      tint: "amber",
      label: t("flowAsk"),
      summary: "scope",
      exits: [{ id: "next" }],
      hasInput: true,
    },
    {
      id: "check",
      icon: GitBranch,
      tint: "indigo",
      label: t("flowCheck"),
      exits: [
        { id: "yes", label: t("flowYes") },
        { id: "no", label: t("flowNo") },
      ],
      hasInput: true,
      issues: 1,
    },
    {
      id: "tests",
      icon: FileCode,
      tint: "sky",
      label: t("flowTests"),
      summary: "tests.sh",
      exits: [{ id: "next" }],
      hasInput: true,
    },
    {
      id: "review",
      icon: Bot,
      tint: "violet",
      label: t("flowReview"),
      exits: [{ id: "next" }],
      hasInput: true,
    },
    {
      id: "done",
      icon: CircleCheck,
      tint: "emerald",
      label: t("flowDone"),
      exits: [],
      hasInput: true,
      shape: "end",
    },
  ]
  const edges: ReadonlyArray<FlowEdge> = [
    { id: "e1", source: "start", exit: "next", target: "ask" },
    { id: "e2", source: "ask", exit: "next", target: "check" },
    { id: "e3", source: "check", exit: "yes", target: "tests" },
    { id: "e4", source: "check", exit: "no", target: "review" },
    { id: "e5", source: "tests", exit: "next", target: "done" },
    { id: "e6", source: "review", exit: "next", target: "ask" },
  ]
  const palette: ReadonlyArray<FlowPickItem> = [
    {
      type: "script",
      icon: FileCode,
      tint: "sky",
      label: t("flowTests"),
      description: t("flowScriptHelp"),
      group: t("flowActions"),
    },
    {
      type: "agent",
      icon: Bot,
      tint: "violet",
      label: t("flowReview"),
      description: t("flowAgentHelp"),
      group: t("flowActions"),
    },
    {
      type: "loop",
      icon: Repeat,
      tint: "indigo",
      label: t("flowLoop"),
      description: t("flowLoopHelp"),
      group: t("flowLogic"),
    },
  ]
  return { nodes, edges, palette }
}

/** The flow canvas (W12): editable with its palette, and read-only with a run's statuses. */
export const FlowSection = () => {
  const t = useT(MoreGalleryMessages)
  const sample = useSample()
  const [positions, setPositions] = useState<Readonly<Record<string, XY>>>({})
  const [edges, setEdges] = useState(sample.edges)
  const [selected, setSelected] = useState<ReadonlyArray<string>>([])
  const [template, setTemplate] = useState(
    "Relire {{ start.mr }} avec {{ nodes.ask.scope }} {{ nope }}",
  )
  const [json, setJson] = useState(
    '{\n  "version": 1,\n  "name": "run-tests",\n  "exclusive": true\n}',
  )
  const nodes = sample.nodes.map((node) =>
    positions[node.id] === undefined ? node : { ...node, position: positions[node.id] },
  )
  const placed = nodes.every((node) => node.position !== undefined) ? nodes : sample.nodes
  const statuses: Record<string, FlowNode["status"]> = {
    start: "done",
    ask: "done",
    check: "done",
    tests: "running",
    review: "pending",
    done: "pending",
  }
  return (
    <Section title={t("flowTitle")}>
      <div className="flex flex-col gap-4">
        <div className="h-[420px] overflow-hidden rounded-xl border border-default">
          <FlowCanvas
            mode="edit"
            nodes={placed}
            edges={edges}
            selected={selected}
            onSelect={setSelected}
            palette={sample.palette}
            onMove={(moves) => setPositions((all) => ({ ...all, ...moves }))}
            onTidyUp={setPositions}
            onConnect={(source, exit, target) =>
              setEdges((all) => [
                ...all.filter((edge) => !(edge.source === source && edge.exit === exit)),
                { id: `${source}-${exit}-${target}`, source, exit, target },
              ])
            }
            onDelete={(removed) =>
              setEdges((all) =>
                all.filter((edge) => !removed.edges.some((one) => one.id === edge.id)),
              )
            }
            onAdd={() => {}}
          />
        </div>
        <ReferenceField
          label={t("flowTemplate")}
          value={template}
          onChange={setTemplate}
          known={(path) => path.startsWith("start.") || path.startsWith("nodes.")}
          groups={[
            {
              id: "start",
              label: t("flowStart"),
              icon: Play,
              tint: "violet",
              items: [{ path: "start.mr", type: "Merge request" }],
            },
            {
              id: "nodes.ask",
              label: t("flowAsk"),
              icon: ListChecks,
              tint: "amber",
              items: [{ path: "nodes.ask.scope" }],
            },
          ]}
        />
        <CodeField
          language="json"
          value={json}
          onChange={setJson}
          aria-label="workflow.json"
          minLines={4}
        />
        <div className="h-[320px] overflow-hidden rounded-xl border border-default">
          <FlowCanvas
            mode="view"
            nodes={sample.nodes.map((node) => ({ ...node, status: statuses[node.id] }))}
            edges={sample.edges.map((edge) => ({
              ...edge,
              taken: ["e1", "e2", "e3"].includes(edge.id),
            }))}
            selected={[]}
            onSelect={() => {}}
          />
        </div>
      </div>
    </Section>
  )
}
