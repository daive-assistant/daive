import { Bot, CircleDot, FileText, GitMerge, MessagesSquare, Workflow } from "lucide-react"
import { useState } from "react"
import {
  DataList,
  DateField,
  Duration,
  Elapsed,
  Highlight,
  InlineStatus,
  KindIcon,
  MiddleTruncate,
  PriorityIcon,
  Section,
  SyncStatus,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"

const Demo = ({
  label,
  children,
}: {
  readonly label: string
  readonly children: React.ReactNode
}) => (
  <div className="flex flex-col gap-2">
    <span className="text-caption text-tertiary">{label}</span>
    {children}
  </div>
)

/** DataList, kind icons, references, truncation, durations, matches, sync and inline states. */
export const DataSection = () => {
  const t = useT(MoreGalleryMessages)
  const [deadline, setDeadline] = useState<string | null>("2026-12-14")
  // Since when the samples of `Elapsed` count: a minute and twelve seconds before the page opened.
  const [since] = useState(() => Date.now() - 72_000)
  const priorities = [
    t("priorityNone"),
    t("priorityUrgent"),
    t("priorityHigh"),
    t("priorityMedium"),
    t("priorityLow"),
  ]
  return (
    <Section title={t("data")}>
      <div className="grid gap-8 lg:grid-cols-2">
        <Demo label={t("priorities")}>
          <div className="flex flex-wrap items-center gap-4 text-body text-primary">
            {priorities.map((label, priority) => (
              <span key={label} className="inline-flex items-center gap-1.5">
                <PriorityIcon priority={priority} label={label} />
                {label}
              </span>
            ))}
          </div>
        </Demo>
        <Demo label={t("deadline")}>
          <div className="max-w-60">
            <DateField value={deadline} onChange={setDeadline} aria-label={t("deadline")} />
          </div>
        </Demo>
        <Demo label={t("dataList")}>
          <DataList
            divided
            items={[
              { key: { literal: t("account") }, value: t("accountValue"), tone: "ok" },
              { key: t("scopes"), value: "read_api, read_repository", mono: true, tone: "warn" },
              { key: t("expires"), value: t("expiresValue") },
              {
                key: t("pipeline"),
                value: t("failed"),
                tone: "danger",
                source: <span className="text-caption text-tertiary">{t("fromMr")}</span>,
              },
              { key: t("branchLabel"), value: "feat/login-redirect", mono: true },
            ]}
          />
        </Demo>
        <Demo label={`${t("dataList")} · stacked`}>
          <DataList
            layout="stacked"
            items={[
              { key: t("project"), value: "team/api", mono: true },
              { key: t("branchLabel"), value: "feat/pipeline-pagination", mono: true, tone: "ok" },
            ]}
          />
        </Demo>
        <Demo label={t("kinds")}>
          <div className="flex flex-wrap items-end gap-3">
            <KindIcon icon={MessagesSquare} tint="lime" size={32} label={t("session")} />
            <KindIcon icon={GitMerge} tint="lilac" size={32} label="Merge request" />
            <KindIcon icon={Workflow} tint="aqua" size={24} label="Pipeline" />
            <KindIcon icon={FileText} tint="stone" size={24} label="Document" />
            <KindIcon icon={Bot} tint="lime" size={20} label="Agent" />
            <KindIcon icon={CircleDot} tint="aqua" size={20} label="Issue" />
          </div>
        </Demo>
        <Demo label="MiddleTruncate">
          <div className="flex w-64 flex-col gap-1 rounded-lg border border-subtle bg-raised p-2 font-mono text-mono">
            <MiddleTruncate
              text="~/code/design-system/packages/components/src/forms/SchemaFields.tsx"
              keepEnd={18}
            />
            <MiddleTruncate text="feat/very-long-branch-name-for-the-login-redirect-fix" />
          </div>
        </Demo>
        <Demo label={`${t("durations")} · ${t("highlights")}`}>
          <div className="flex flex-wrap items-center gap-4 text-body">
            <Duration ms={2_400} />
            <Duration ms={72_000} />
            <Duration ms={3 * 3_600_000 + 5 * 60_000} />
            <Highlight text="feat/login-redirect" ranges={[[5, 10]]} />
            <Highlight
              text="fix/main-crash-on-logout"
              ranges={[
                [4, 8],
                [15, 17],
              ]}
              className="font-mono text-mono"
            />
          </div>
        </Demo>
        <Demo label="Elapsed">
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 text-body">
            <dt className="text-caption text-tertiary">{t("elapsedCounting")}</dt>
            <dd>
              <Elapsed from={since} className="text-primary" />
            </dd>
            <dt className="text-caption text-tertiary">{t("elapsedFrozen")}</dt>
            <dd>
              <Elapsed from={since} frozen className="text-secondary" />
            </dd>
            <dt className="text-caption text-tertiary">{t("elapsedUntil")}</dt>
            <dd>
              <Elapsed from={since} until={since + 3 * 60_000 + 4_000} className="text-secondary" />
            </dd>
          </dl>
        </Demo>
        <Demo label={t("syncs")}>
          <div className="flex flex-col gap-2">
            <SyncStatus tone="success" label={t("syncFresh")} onRefresh={() => {}} />
            <SyncStatus tone="working" label={t("syncWorking")} />
            <SyncStatus
              tone="waiting"
              label={t("syncStale")}
              onRefresh={() => {}}
              detail={t("syncDetail")}
            />
            <SyncStatus
              tone="danger"
              label={t("syncFailed")}
              onRefresh={() => {}}
              detail={t("syncDetail")}
            />
          </div>
        </Demo>
        <Demo label={t("inlineStates")}>
          <div className="flex flex-wrap items-center gap-4">
            <InlineStatus state="saving" />
            <InlineStatus state="saved" />
            <InlineStatus state={{ error: t("saveFailed") }} />
          </div>
        </Demo>
      </div>
    </Section>
  )
}
