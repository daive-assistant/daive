import { Bug, CircleAlert, Clock, FolderGit2, GitMerge, Workflow } from "lucide-react"
import type { ReactNode } from "react"
import {
  BarChart,
  type ChartPoint,
  DonutChart,
  LineChart,
  Section,
  WidgetCard,
} from "../../src/ui/index.ts"
import { useFormatters, useT } from "../../src/ui/internal/i18n.tsx"
import type { LucideIcon, Tint } from "../../src/ui/types.ts"
import { MoreGalleryMessages } from "./messages.ts"
import {
  ERRORS_PER_HOUR,
  ISSUES_BY_LABEL,
  MRS_BY_PROJECT,
  MRS_PER_WEEK,
  PIPELINE_MINUTES,
  PIPELINES_PER_DAY,
} from "./samples.ts"

const DAY = 86_400_000
const HOUR = 3_600_000
const NOW = Date.UTC(2026, 11, 13, 12)

/** A chart in the box a dashboard widget gives it: a card of a fixed height. */
const Tile = ({
  title,
  icon,
  tint,
  children,
}: {
  readonly title: string
  readonly icon: LucideIcon
  readonly tint: Tint
  readonly children: ReactNode
}) => (
  <WidgetCard title={title} icon={icon} tint={tint} className="h-80">
    {children}
  </WidgetCard>
)

/**
 * Charts as dashboard widgets show the answer of a query: per week, per hour, per day, by label,
 * by project; side by side, stacked, across, as a ring; six series; nothing to show.
 */
export const ChartsSection = () => {
  const t = useT(MoreGalleryMessages)
  const f = useFormatters()
  const weeks: ReadonlyArray<ChartPoint> = MRS_PER_WEEK.opened.map((opened, i) => ({
    x: f.date(MRS_PER_WEEK.start + i * 7 * DAY, NOW),
    values: [opened, MRS_PER_WEEK.merged[i] ?? null],
  }))
  const hours: ReadonlyArray<ChartPoint> = ERRORS_PER_HOUR.server.map((server, i) => ({
    x: f.time(ERRORS_PER_HOUR.start + i * HOUR),
    values: [server, ERRORS_PER_HOUR.browser[i] ?? null],
  }))
  const days: ReadonlyArray<ChartPoint> = PIPELINES_PER_DAY.passed.map((passed, i) => ({
    x: f.date(PIPELINES_PER_DAY.start + i * DAY, NOW),
    values: [passed, PIPELINES_PER_DAY.failed[i] ?? null, PIPELINES_PER_DAY.canceled[i] ?? null],
  }))
  const durationWeeks: ReadonlyArray<ChartPoint> = Array.from({ length: 8 }, (_, i) => ({
    x: f.date(MRS_PER_WEEK.start + (i + 4) * 7 * DAY, NOW),
    values: PIPELINE_MINUTES.map(([, minutes]) => minutes[i] ?? null),
  }))
  return (
    <Section title={t("charts")}>
      <div className="grid gap-4 lg:grid-cols-2">
        <Tile title={t("chartMrsPerWeek")} icon={GitMerge} tint="violet">
          <LineChart
            area
            ariaLabel={t("chartMrsPerWeek")}
            points={weeks}
            series={[
              { key: "opened", label: t("chartOpened") },
              { key: "merged", label: t("chartMerged") },
            ]}
          />
        </Tile>
        <Tile title={t("chartErrorsPerHour")} icon={CircleAlert} tint="rose">
          <BarChart
            ariaLabel={t("chartErrorsPerHour")}
            points={hours}
            series={[
              { key: "server", label: t("chartServer") },
              { key: "browser", label: t("chartBrowser") },
            ]}
          />
        </Tile>
        <Tile title={t("chartPipelinesPerDay")} icon={Workflow} tint="sky">
          <BarChart
            stacked
            ariaLabel={t("chartPipelinesPerDay")}
            points={days}
            series={[
              { key: "passed", label: t("chartPassed") },
              { key: "failed", label: t("chartFailed") },
              { key: "canceled", label: t("chartCanceled") },
            ]}
          />
        </Tile>
        <Tile title={t("chartIssuesByLabel")} icon={Bug} tint="amber">
          <BarChart
            horizontal
            ariaLabel={t("chartIssuesByLabel")}
            points={ISSUES_BY_LABEL.map(([label, count]) => ({ x: label, values: [count] }))}
            series={[{ key: "issues", label: t("chartIssues") }]}
          />
        </Tile>
        <Tile title={t("chartMrsByProject")} icon={FolderGit2} tint="indigo">
          <DonutChart
            ariaLabel={t("chartMrsByProject")}
            slices={MRS_BY_PROJECT.map(([label, value]) => ({ label, value }))}
          />
        </Tile>
        <Tile title={t("chartPipelineDuration")} icon={Clock} tint="emerald">
          <LineChart
            ariaLabel={t("chartPipelineDuration")}
            points={durationWeeks}
            series={PIPELINE_MINUTES.map(([project]) => ({ key: project, label: project }))}
            formatValue={(minutes) => (minutes === 0 ? f.number(0) : f.duration(minutes * 60_000))}
          />
        </Tile>
        <Tile title={t("chartNoData")} icon={GitMerge} tint="zinc">
          <LineChart ariaLabel={t("chartNoData")} points={[]} series={[]} />
        </Tile>
      </div>
    </Section>
  )
}
