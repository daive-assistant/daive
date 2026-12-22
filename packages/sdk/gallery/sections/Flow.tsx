import {
  Bell,
  Bot,
  CircleCheck,
  FileCode,
  GitBranch,
  Hourglass,
  ListChecks,
  Play,
  Repeat,
  Send,
  Wrench,
} from "lucide-react"
import { useState } from "react"
import {
  CodeField,
  FLOW_CARD_WIDTH,
  FLOW_FRAME_PADDING,
  FLOW_GAP,
  FlowCanvas,
  type FlowEdge,
  type FlowFrame,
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

/** The flow canvas: editable with its palette, and read-only with a run's statuses. */
export const FlowSection = () => {
  const t = useT(MoreGalleryMessages)
  const sample = useSample()
  const [positions, setPositions] = useState<Readonly<Record<string, XY>>>({})
  const [edges, setEdges] = useState(sample.edges)
  const [selected, setSelected] = useState<ReadonlyArray<string>>([])
  const [template, setTemplate] = useState(
    "Review {{ start.change }} with {{ nodes.ask.scope }} {{ nope }}",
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
              items: [{ path: "start.change", type: "Change" }],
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
        <BlocksSample />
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

/** A step of the workflow sample: its card, and the blocks it is in. */
interface Step {
  readonly id: string
  readonly kind: "start" | "review" | "fix" | "wait" | "post" | "notify"
  readonly blocks: ReadonlyArray<string>
}

const FIRST_STEPS: ReadonlyArray<Step> = [
  { id: "start", kind: "start", blocks: [] },
  { id: "review", kind: "review", blocks: [] },
  { id: "fix", kind: "fix", blocks: ["each"] },
  { id: "wait", kind: "wait", blocks: ["each", "repeat"] },
  { id: "post", kind: "post", blocks: [] },
]

/**
 * A workflow as its plugin draws it: steps in a row at given positions (dagre is not called),
 * a frame per block with room for it, a mark on each card, a + on every line. Inserting or moving
 * a card puts it in the blocks of both ends of the line.
 */
function BlocksSample() {
  const t = useT(MoreGalleryMessages)
  const [steps, setSteps] = useState(FIRST_STEPS)
  const [added, setAdded] = useState(0)
  const [selected, setSelected] = useState<ReadonlyArray<string>>([])
  const looks = {
    start: { icon: Play, tint: "violet", label: t("flowStart") },
    review: { icon: Bot, tint: "violet", label: t("flowReviewMr") },
    fix: { icon: Wrench, tint: "amber", label: t("flowFix") },
    wait: { icon: Hourglass, tint: "sky", label: t("flowWaitPipeline") },
    post: { icon: Send, tint: "emerald", label: t("flowPost") },
    notify: { icon: Bell, tint: "rose", label: t("flowNotify") },
  } as const
  const marks: Partial<Record<Step["kind"], FlowNode["mark"]>> = {
    review: { label: t("flowKept"), tone: "success" },
    fix: { label: t("flowWillRunChanged"), tone: "warning" },
    wait: { label: t("flowWillRun"), tone: "info" },
    post: { label: t("flowWillRun"), tone: "info" },
  }
  // Left to right; a step entering or leaving a block leaves room for its frame.
  let x = 0
  const nodes = steps.map((step, index): FlowNode => {
    const before = steps[index - 1]
    const crossed =
      before === undefined
        ? 0
        : before.blocks.filter((block) => !step.blocks.includes(block)).length +
          step.blocks.filter((block) => !before.blocks.includes(block)).length
    if (index > 0) x += FLOW_CARD_WIDTH + FLOW_GAP + crossed * FLOW_FRAME_PADDING
    const look = looks[step.kind]
    return {
      id: step.id,
      ...look,
      exits: [{ id: "next" }],
      hasInput: step.kind !== "start",
      ...(step.kind === "start" ? { shape: "start" as const } : {}),
      position: { x, y: 0 },
      mark: marks[step.kind],
    }
  })
  const edges = steps.slice(1).map(
    (step, index): FlowEdge => ({
      id: `${steps[index]?.id}-${step.id}`,
      source: steps[index]?.id ?? "",
      exit: "next",
      target: step.id,
      insert: true,
    }),
  )
  const frames: ReadonlyArray<FlowFrame> = [
    { id: "each", label: t("flowEachFinding"), icon: ListChecks, tint: "indigo" as const },
    { id: "repeat", label: t("flowRepeatGreen"), icon: Repeat, tint: "indigo" as const },
  ].map((frame) => ({
    ...frame,
    nodes: steps.flatMap((step) => (step.blocks.includes(frame.id) ? [step.id] : [])),
  }))
  /** Puts `step` between the ends of `edge`, in the blocks they share. */
  const put = (all: ReadonlyArray<Step>, step: Step, edge: FlowEdge) => {
    const rest = all.filter((one) => one.id !== step.id)
    const from = rest.find((one) => one.id === edge.source)
    const to = rest.find((one) => one.id === edge.target)
    const blocks = from?.blocks.filter((block) => to?.blocks.includes(block) === true) ?? []
    const at = rest.findIndex((one) => one.id === edge.source) + 1
    return [...rest.slice(0, at), { ...step, blocks }, ...rest.slice(at)]
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-small text-secondary">{t("flowBlocksHelp")}</p>
      <div className="h-[360px] overflow-hidden rounded-xl border border-default">
        <FlowCanvas
          mode="edit"
          label={t("flowBlocks")}
          nodes={nodes}
          edges={edges}
          frames={frames}
          selected={selected}
          onSelect={setSelected}
          palette={[
            {
              type: "notify",
              ...looks.notify,
              description: t("flowScriptHelp"),
              group: t("flowActions"),
            },
          ]}
          onAdd={(_type, _position, from) => {
            const line = edges.find((edge) => edge.source === (from?.source ?? steps.at(-2)?.id))
            if (line === undefined) return
            setSteps((all) => put(all, { id: `notify-${added}`, kind: "notify", blocks: [] }, line))
            setAdded((count) => count + 1)
          }}
          onMoveTo={(id, edge) =>
            setSteps((all) => {
              const step = all.find((one) => one.id === id)
              return step === undefined ? all : put(all, step, edge)
            })
          }
        />
      </div>
    </div>
  )
}
