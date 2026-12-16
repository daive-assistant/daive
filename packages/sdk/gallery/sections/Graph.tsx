import { ShieldAlert } from "lucide-react"
import { useState } from "react"
import {
  GraphCanvas,
  type GraphEdge,
  type GraphLegendItem,
  type GraphNode,
  Section,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"

/**
 * A vault in small: two topics, their decisions, facts and procedures, a link to a note not
 * written yet (dashed) and a note written after outside text (its mark).
 */
const useSample = () => {
  const t = useT(MoreGalleryMessages)
  const note = (
    id: string,
    label: string,
    kind: "hub" | "decision" | "knowledge" | "procedure",
  ): GraphNode => ({
    id,
    label,
    shape:
      kind === "hub"
        ? "hexagon"
        : kind === "decision"
          ? "diamond"
          : kind === "knowledge"
            ? "circle"
            : "square",
    tint:
      kind === "hub"
        ? "violet"
        : kind === "decision"
          ? "amber"
          : kind === "knowledge"
            ? "sky"
            : "emerald",
  })
  const nodes: ReadonlyArray<GraphNode> = [
    note("api", "API", "hub"),
    note("web", "Web", "hub"),
    note("rate", "Rate limit per API key", "decision"),
    note("cursor", "Cursor pagination", "decision"),
    note("cache", "Cache the catalog", "decision"),
    note("redirect", "Login redirect", "knowledge"),
    note("webhooks", "Webhook retries", "knowledge"),
    {
      ...note("health", "Health endpoint", "knowledge"),
      mark: { icon: ShieldAlert, label: t("graphOutside") },
    },
    note("deploy", "Deploy the API", "procedure"),
    note("review", "Review a merge request", "procedure"),
    note("dark", "Dark mode", "decision"),
    {
      id: "rollback",
      label: "Roll back a deployment",
      shape: "square",
      dashed: true,
      description: t("graphToCreate"),
    },
  ]
  const edges: ReadonlyArray<GraphEdge> = [
    { source: "api", target: "rate" },
    { source: "api", target: "cursor" },
    { source: "api", target: "cache" },
    { source: "api", target: "redirect" },
    { source: "api", target: "webhooks" },
    { source: "api", target: "health" },
    { source: "api", target: "deploy" },
    { source: "deploy", target: "health" },
    { source: "deploy", target: "rollback" },
    { source: "review", target: "deploy" },
    { source: "web", target: "dark" },
    { source: "web", target: "redirect" },
    { source: "cursor", target: "cache" },
  ]
  const legend: ReadonlyArray<GraphLegendItem> = [
    { shape: "hexagon", label: t("graphHub") },
    { shape: "diamond", label: t("graphDecision") },
    { shape: "circle", label: t("graphKnowledge") },
    { shape: "square", label: t("graphProcedure") },
    { shape: "square", dashed: true, label: t("graphToCreate") },
  ]
  return { nodes, edges, legend }
}

export const GraphSection = () => {
  const t = useT(MoreGalleryMessages)
  const { nodes, edges, legend } = useSample()
  const [opened, setOpened] = useState<string | null>(null)
  const label = (id: string) => nodes.find((node) => node.id === id)?.label ?? id
  return (
    <Section title={t("graphTitle")}>
      <div className="flex flex-col gap-4">
        <div className="h-[420px]">
          <GraphCanvas
            nodes={nodes}
            edges={edges}
            label={t("graphLabel")}
            legend={legend}
            onOpen={setOpened}
          />
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-small text-secondary">{t("graphLocal")}</p>
          <div className="h-[240px] w-[360px] max-w-full">
            <GraphCanvas
              nodes={nodes}
              edges={edges}
              label={t("graphLocal")}
              focus="deploy"
              depth={1}
              compact
              onOpen={setOpened}
            />
          </div>
        </div>
        <p role="status" className="text-small text-secondary">
          {opened === null ? null : t("graphOpened", { label: label(opened) })}
        </p>
      </div>
    </Section>
  )
}
