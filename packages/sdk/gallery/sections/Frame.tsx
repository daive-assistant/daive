import { Eye, GitCompareArrows, GitMerge, PenLine, RefreshCw } from "lucide-react"
import { useState } from "react"
import {
  ActivityBadgeView,
  FrameRow,
  type FrameStage,
  IconButton,
  RelativeTime,
  Section,
  StageEmpty,
  TargetListFrameView,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"

const NOW = Date.now()

/** The presentational pieces of the target list frame (DEC 22/23). */
export const FrameSection = () => {
  const t = useT(MoreGalleryMessages)
  const [view, setView] = useState("mine")
  const [stage, setStage] = useState<string | null>("review")
  const [filter, setFilter] = useState("")
  const stages: ReadonlyArray<FrameStage> = [
    { id: "draft", label: t("stageDraft"), tone: "neutral", icon: PenLine, count: 2 },
    {
      id: "review",
      label: t("stageReview"),
      tone: "info",
      icon: Eye,
      count: 3,
      rule: t("ruleReview"),
    },
    {
      id: "changes",
      label: t("stageChanges"),
      tone: "waiting",
      count: 0,
      attention: true,
      rule: t("ruleChanges"),
      empty: t("emptyChanges"),
    },
    { id: "ready", label: t("stageReady"), tone: "success", icon: GitMerge, count: 4 },
  ]
  const [block, setBlock] = useState<string | null>(null)
  const rows = [
    {
      id: "42",
      title: t("mr1"),
      ref: "team/api!42",
      at: NOW - 12 * 60_000,
      activity: <ActivityBadgeView tone="working" label={t("twoSessions")} onClick={() => {}} />,
    },
    {
      id: "57",
      title: t("mr2"),
      ref: "team/web!57",
      at: NOW - 3 * 3_600_000,
      activity: <ActivityBadgeView tone="waiting" label={t("waitsForMe")} />,
    },
    { id: "61", title: t("mr3"), ref: "team/docs!61", at: NOW - 26 * 3_600_000, activity: null },
  ]
  const wanted = filter.trim().toLowerCase()
  const shown =
    stage === "changes" ? [] : rows.filter((row) => row.title.toLowerCase().includes(wanted))
  return (
    <Section title={t("frame")}>
      <TargetListFrameView
        groups={[
          { view: { id: "mine", label: { literal: t("myMrs") } }, all: 9, stages },
          { view: { id: "review", label: t("toReview") }, all: 4, stages: stages.slice(1, 2) },
        ]}
        view={view}
        stage={stage}
        onSelect={(nextView, nextStage) => {
          setView(nextView)
          setStage(nextStage)
        }}
        blocks={[
          {
            id: "conflicts",
            label: t("stageChanges"),
            tone: "danger",
            icon: GitCompareArrows,
            count: 1,
          },
        ]}
        block={block}
        onBlock={setBlock}
        rule={stages.find((one) => one.id === stage)?.rule}
        empty={stages.find((one) => one.id === stage)?.empty}
        filter={filter}
        onFilterChange={setFilter}
        filterPlaceholder={t("filterPlaceholder")}
        loaded={stage === "changes" ? 0 : 500}
        total={812}
        cap={500}
        matching={shown.length}
        more={{ href: "https://forge.example/dashboard/merge_requests", label: t("openOnForge") }}
        toolbar={<IconButton icon={RefreshCw} label={t("refresh")} variant="secondary" />}
      >
        <ul className="flex flex-col divide-y divide-subtle rounded-lg border border-default bg-raised">
          {shown.map((row) => (
            <li key={row.id}>
              <FrameRow activity={row.activity} className="min-h-row-double px-3 py-2">
                <div className="flex min-w-0 items-center gap-3">
                  <GitMerge aria-hidden className="size-4 shrink-0 text-secondary" />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-body text-primary">{row.title}</span>
                    <span className="flex items-center gap-2 text-small text-tertiary">
                      <span className="font-mono text-mono-sm">{row.ref}</span>
                      <span aria-hidden>·</span>
                      <RelativeTime at={row.at} />
                    </span>
                  </div>
                </div>
              </FrameRow>
            </li>
          ))}
        </ul>
      </TargetListFrameView>
      <div className="flex flex-col gap-2">
        <span className="text-caption text-tertiary">{t("stageEmptyDemo")}</span>
        <div className="grid gap-4 md:grid-cols-2">
          <StageEmpty
            sentence={t("emptyChanges")}
            className="rounded-lg border border-dashed border-default"
          />
          <StageEmpty
            filtered
            onClearFilter={() => {}}
            className="rounded-lg border border-dashed border-default"
          />
        </div>
      </div>
    </Section>
  )
}
