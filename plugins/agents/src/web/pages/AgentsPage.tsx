import {
  pageField,
  type RunSummary,
  type Source,
  subjectKey,
  type TargetKindInfo,
  textOf,
  WORKSPACE_SOURCE_FIELDS,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  ConfirmDialog,
  EmptyState,
  FilterButton,
  Highlight,
  IconButton,
  KindIcon,
  ListSkeleton,
  Page,
  PageHeader,
  PromptBlock,
  RelativeTime,
  rangesOf,
  SearchField,
} from "@daive/sdk/ui"
import {
  catalogAtom,
  causeTextOf,
  DraftsSection,
  hrefOf,
  loadableOf,
  type QueryUpdate,
  RecentRuns,
  RunStatusBadge,
  SchemaFitBadge,
  useHost,
  useLaunch,
  usePageContext,
  useRouteQuery,
  useSubjectLook,
  VerdictBadge,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Bot,
  ChevronRight,
  Copy,
  History,
  LayoutTemplate,
  Play,
  Plus,
  Sparkles,
  SquarePen,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { AgentMessages } from "../../messages.ts"
import type { AgentEntry } from "../../shared/rpcs.ts"
import { useDraftsBeingWritten } from "../components/AuthorDock.tsx"
import { useTaglines, useWhereWords } from "../components/editor/Aside.tsx"
import { FileIssues } from "../components/editor/parts.tsx"
import { useEffortTag, useKindIcon, useKindLabel, useModelLabel } from "../components/labels.ts"
import { TemplateGallery } from "../components/TemplateGallery.tsx"
import {
  agentDraftAtom,
  agentDraftsAtom,
  agentRunsAtom,
  agentsAtom,
  deleteAgentAtom,
  discardAgentDraftAtom,
  draftKey,
  PLUGIN_ID,
  savedAgentAtom,
} from "../data/atoms.ts"
import { type Callable, callableLabelOf, callablesOf } from "../model/callables.ts"
import { isDirty } from "../model/editor.ts"
import {
  AGENT_KIND,
  FILTER_CODEC,
  filterAgents,
  type KindFilter,
  kindCounts,
  kindsOfEntry,
  type ListFilter,
  NO_FILTER,
  type RunStats,
  runsByAgent,
  runsHref,
  statsOf,
  titleOf,
} from "../model/list.ts"
import { draftRoute, editorRoute, newRoute, templatesRoute } from "../routes.ts"

/** How long the agent just saved glows in the list. */
const SAVED_GLOW_MS = 2_500
/** How many runs an unfolded agent lists. */
const LISTED_RUNS = 10
const NO_RUNS: ReadonlyArray<RunSummary> = []

/** The kinds an agent is launched from, as grey chips with their icon. */
const Targets = ({
  kinds,
  info,
}: {
  readonly kinds: ReadonlyArray<KindFilter>
  readonly info: ReadonlyArray<TargetKindInfo>
}) => {
  const kindLabel = useKindLabel(info)
  const iconOf = useKindIcon()
  if (kinds.length === 0) return <span className="text-small text-tertiary">—</span>
  return kinds.map((kind) => {
    const Icon = iconOf(kind)
    return (
      <span
        key={kind ?? "workspace"}
        className="inline-flex items-center gap-1 rounded-md bg-sunken px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-secondary"
      >
        <Icon aria-hidden className="size-3" />
        {kindLabel(kind)}
      </span>
    )
  })
}

/** The figures of the runs of an agent: share OK, median duration, mean cost. */
const useFigures = (stats: RunStats) => {
  const t = useT(AgentMessages)
  const f = useFormatters()
  return {
    ok:
      stats.okRate === null
        ? null
        : { text: t("list.okRate", { rate: stats.okRate }), title: t("list.okTitle") },
    duration:
      stats.medianDurationMs === null
        ? null
        : { text: f.duration(stats.medianDurationMs), title: t("list.durationTitle") },
    cost:
      stats.meanCostUsd === null
        ? null
        : { text: f.usd(stats.meanCostUsd), title: t("list.costTitle") },
  }
}

const Figure = ({ figure }: { readonly figure: { text: string; title: string } | null }) =>
  figure === null ? null : (
    <>
      {" · "}
      <span title={figure.title}>{figure.text}</span>
    </>
  )

const StatsCell = ({ stats }: { readonly stats: RunStats }) => {
  const t = useT(AgentMessages)
  const { ok, duration, cost } = useFigures(stats)
  if (stats.count === 0) return <span className="text-small text-tertiary">{t("list.none")}</span>
  return (
    <>
      <span className="block truncate text-small text-primary tabular-nums">
        {t("list.runCount", { count: stats.count })}
        <span className="text-secondary">
          <Figure figure={ok} />
        </span>
      </span>
      {duration === null ? null : (
        <span className="block truncate text-[11px] text-secondary tabular-nums">
          <span title={duration.title}>{duration.text}</span>
          <Figure figure={cost} />
        </span>
      )}
    </>
  )
}

/** A run in an unfolded agent: its status or Claude's verdict, what it ran on, its cost, when. */
const RunLine = ({ run }: { readonly run: RunSummary }) => {
  const t = useT(AgentMessages)
  const f = useFormatters()
  const target = Object.values(run.targets)[0]?.[0]?.label ?? run.placement.workspace
  return (
    <li>
      <a
        href={hrefOf(`/runs/${run.id}`)}
        className="flex min-w-0 items-center gap-3 px-3 py-2 text-small transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        {run.result === null || !["succeeded", "failed"].includes(run.status) ? (
          <RunStatusBadge status={run.status} abandoning={run.abandoning} />
        ) : (
          <VerdictBadge verdict={run.result.verdict} />
        )}
        <span className="min-w-0 flex-1 truncate text-primary">
          {target}
          {run.result === null ? null : (
            <span className="text-secondary"> · {run.result.summary}</span>
          )}
        </span>
        {run.limit === "turns" ? (
          <span className="shrink-0 text-[11px] text-waiting">{t("details.limit")}</span>
        ) : null}
        {run.usage === null ? null : (
          <span className="hidden shrink-0 text-[11px] text-tertiary tabular-nums sm:inline">
            {f.duration(run.usage.durationMs)} · {f.usd(run.usage.costUsd)}
          </span>
        )}
        <RelativeTime at={run.createdAt} className="shrink-0 text-[11px] text-tertiary" />
      </a>
    </li>
  )
}

const RunHistory = ({
  runs,
  stats,
}: {
  readonly runs: ReadonlyArray<RunSummary>
  readonly stats: RunStats
}) => {
  const t = useT(AgentMessages)
  const f = useFormatters()
  const shown = runs.slice(0, LISTED_RUNS)
  return (
    <div className="flex flex-col gap-2">
      <p className="text-secondary tabular-nums">
        {t("list.runCount", { count: stats.count })}
        {stats.okRate === null ? null : ` · ${t("list.okRate", { rate: stats.okRate })}`}
        {stats.medianDurationMs === null
          ? null
          : ` · ${t("details.medianDuration", { duration: f.duration(stats.medianDurationMs) })}`}
        {stats.meanCostUsd === null
          ? null
          : ` · ${t("details.meanCost", { cost: f.usd(stats.meanCostUsd) })}`}
      </p>
      <ul className="divide-y divide-subtle overflow-hidden rounded-lg border border-subtle bg-raised">
        {shown.map((run) => (
          <RunLine key={run.id} run={run} />
        ))}
      </ul>
      {runs.length > shown.length ? (
        <p className="text-tertiary">
          {t("details.lastOf", { shown: shown.length, total: runs.length })}
        </p>
      ) : null}
    </div>
  )
}

const Term = ({ label, children }: { readonly label: ReactNode; readonly children: ReactNode }) => (
  <>
    <dt className="pt-px font-medium text-secondary">{label}</dt>
    <dd className="min-w-0 text-primary">{children}</dd>
  </>
)

const None = () => {
  const t = useT(AgentMessages)
  return <span className="text-tertiary">{t("list.none")}</span>
}

/**
 * The actions of an unfolded agent: launch it, duplicate it, see its runs, delete it. Deleting
 * asks first: its file goes, its past runs stay.
 */
const AgentActions = ({ entry }: { readonly entry: AgentEntry }) => {
  const t = useT(AgentMessages)
  const host = useHost()
  const launch = useLaunch()
  const remove = useAtomSet(deleteAgentAtom, { mode: "promiseExit" })
  const [confirming, setConfirming] = useState(false)
  const launchable = entry.document !== null && entry.issues.length === 0
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="primary"
        size="sm"
        icon={Play}
        disabledReason={launchable ? undefined : t("menu.cannotLaunch")}
        onClick={() => launch({ targets: [], subject: { kind: AGENT_KIND, name: entry.name } })}
      >
        {t("menu.launch")}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        icon={Copy}
        href={hrefOf(newRoute({ from: entry.name }))}
        disabled={entry.document === null}
      >
        {t("menu.duplicate")}
      </Button>
      <Button variant="secondary" size="sm" icon={History} href={hrefOf(runsHref(entry.name))}>
        {t("menu.runs")}
      </Button>
      <Button variant="danger" size="sm" icon={Trash2} onClick={() => setConfirming(true)}>
        {t("menu.delete")}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="danger"
        title={t("delete.title", { name: titleOf(entry) })}
        body={
          <span className="flex flex-col gap-1">
            <span>{t("delete.description")}</span>
            <code className="font-mono text-[12px] text-secondary">{`agents/${entry.name}.json`}</code>
          </span>
        }
        confirmLabel={t("delete.confirm")}
        onConfirm={async () => {
          const exit = await remove({ payload: { name: entry.name } })
          if (Exit.isFailure(exit)) throw exit.cause
          host.toast({
            tone: "success",
            title: AgentMessages.text("delete.done", { name: titleOf(entry) }),
          })
        }}
        describeError={(cause) =>
          Cause.isCause(cause) ? <TextView text={causeTextOf(cause)} /> : null
        }
      />
    </div>
  )
}

const AgentDetails = ({
  entry,
  runs,
  stats,
  kinds,
  callables,
}: {
  readonly entry: AgentEntry
  readonly runs: ReadonlyArray<RunSummary>
  readonly stats: RunStats
  readonly kinds: ReadonlyArray<TargetKindInfo>
  readonly callables: ReadonlyArray<Callable>
}) => {
  const t = useT(AgentMessages)
  const kindLabel = useKindLabel(kinds)
  const text = useText()
  /** Where an input's value comes from, by the field's label ("Source branch"), not its id. */
  const fieldWords = (kind: string, source: Source): string => {
    switch (source.from) {
      case "target": {
        if (source.field === undefined) return t("targets.itself")
        const info = kinds
          .find((one) => one.kind === kind)
          ?.fields.find((one) => one.name === source.field)
        return info === undefined ? source.field : text(info.label)
      }
      case "workspace": {
        const info = WORKSPACE_SOURCE_FIELDS.find((one) => one.name === source.field)
        return info === undefined ? source.field : text(info.label)
      }
      case "value":
        return textOf(source.value)
    }
  }
  const taglines = useTaglines()
  const where = useWhereWords()
  const document = entry.document
  return (
    <div className="flex flex-col gap-3">
      <AgentActions entry={entry} />
      {entry.issues.length === 0 ? null : (
        <div className="rounded-lg bg-danger-soft px-3 py-2.5">
          <FileIssues issues={entry.issues} />
        </div>
      )}
      <dl className="grid gap-x-4 gap-y-3 text-small sm:grid-cols-[6rem_minmax(0,1fr)]">
        {document === null ? null : (
          <>
            <Term label={t("details.inputs")}>
              {document.inputs.length === 0 ? (
                <None />
              ) : (
                <ul className="flex flex-col gap-1">
                  {document.inputs.map((input) => {
                    const sources = document.bindings.flatMap((binding) => {
                      const source = binding.inputs?.[input.name]
                      if (source === undefined) return []
                      return [`${kindLabel(binding.kind)} · ${fieldWords(binding.kind, source)}`]
                    })
                    return (
                      <li
                        key={input.name}
                        className="flex flex-wrap items-baseline gap-x-2 gap-y-1"
                      >
                        <span className="rounded-md bg-tint-violet px-1.5 py-px font-mono text-[11px] text-tint-violet-fg">{`{{ ${input.name} }}`}</span>
                        {sources.length === 0 ? (
                          <span className="text-secondary">{t("details.typed")}</span>
                        ) : (
                          sources.map((one) => (
                            <span key={one} className="text-secondary">
                              ← {one}
                            </span>
                          ))
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </Term>
            <Term label={t("details.where")}>
              <span className="text-secondary">{where(document)}</span>
            </Term>
            <Term label={t("details.claude")}>
              <span className="flex flex-wrap gap-1">
                {taglines(document).map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md bg-sunken px-1.5 py-0.5 text-[11px] text-secondary"
                  >
                    {tag}
                  </span>
                ))}
              </span>
            </Term>
            {(document.tools ?? []).length === 0 ? null : (
              <Term label={t("details.tools")}>
                <span className="flex flex-wrap gap-1">
                  {(document.tools ?? []).map((id) => (
                    <span
                      key={id}
                      title={id}
                      className="rounded-md bg-sunken px-1.5 py-0.5 text-[11px] text-secondary"
                    >
                      {callableLabelOf(callables, id, text)}
                    </span>
                  ))}
                </span>
              </Term>
            )}
            <Term label={t("details.instructions")}>
              <PromptBlock
                source={document.instructions}
                placeholders={document.inputs.map((one) => one.name)}
                className="max-h-72 overflow-auto rounded-lg border border-subtle bg-raised px-3 py-2"
              />
            </Term>
          </>
        )}
        <Term label={t("details.file")}>
          <code className="font-mono text-[12px] text-secondary" title={entry.file}>
            agents/{entry.name}.json
          </code>
        </Term>
        <Term label={t("details.runs")}>
          {runs.length === 0 ? (
            <span className="text-secondary">{t("list.noRuns")}</span>
          ) : (
            <RunHistory runs={runs} stats={stats} />
          )}
        </Term>
      </dl>
    </div>
  )
}

const AgentRow = ({
  entry,
  runs,
  query,
  unfolded,
  onToggle,
  glowing,
  kinds,
  callables,
}: {
  readonly entry: AgentEntry
  readonly runs: ReadonlyArray<RunSummary>
  readonly query: string
  readonly unfolded: boolean
  readonly onToggle: () => void
  readonly glowing: boolean
  readonly kinds: ReadonlyArray<TargetKindInfo>
  readonly callables: ReadonlyArray<Callable>
}) => {
  const t = useT(AgentMessages)
  const modelLabel = useModelLabel()
  const effortTag = useEffortTag()
  const look = useSubjectLook()({ kind: AGENT_KIND, name: entry.name })
  const details = useId()
  const document = entry.document
  const broken = entry.issues.length > 0
  const drafted = useAtomValue(agentDraftAtom(draftKey(entry.name)))
  const hasDraft = drafted !== null && isDirty(drafted.draft)
  const stats = statsOf(runs)
  const row = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    if (glowing) row.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [glowing])
  const label = titleOf(entry)
  const second =
    document === null
      ? t("list.unreadable")
      : document.description.trim() !== ""
        ? document.description
        : document.instructions.replace(/\s+/g, " ").trim()
  const effort = document?.effort
  return (
    <>
      <tr
        ref={row}
        data-testid={`agent-row-${entry.name}`}
        data-glow={glowing ? "" : undefined}
        className={
          glowing
            ? "bg-tint-violet align-top transition-colors duration-700"
            : unfolded
              ? "bg-sunken align-top transition-colors duration-700"
              : "align-top transition-colors duration-700 hover:bg-hover"
        }
      >
        <td className="p-0">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={unfolded}
            aria-controls={details}
            aria-label={t("list.details", { name: label })}
            className="flex w-full min-w-0 items-start gap-2.5 py-3 pr-4 pl-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <ChevronRight
              aria-hidden
              className={
                unfolded
                  ? "mt-1.5 size-4 shrink-0 rotate-90 text-tertiary transition-transform"
                  : "mt-1.5 size-4 shrink-0 text-tertiary transition-transform"
              }
            />
            <KindIcon
              icon={look.icon}
              tint={broken ? "rose" : look.tint}
              size={28}
              label={t("kind")}
            />
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="font-semibold text-primary">
                  <Highlight text={label} ranges={rangesOf(label, query)} />
                </span>
                {broken ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-danger-soft px-1.5 py-0.5 text-[11px] font-medium text-danger ring-1 ring-danger-line ring-inset">
                    <TriangleAlert aria-hidden className="size-3" />
                    {t("list.issues", { count: entry.issues.length })}
                  </span>
                ) : null}
                <SchemaFitBadge holder={subjectKey({ kind: AGENT_KIND, name: entry.name })} />
                {hasDraft ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-waiting-soft px-1.5 py-0.5 text-[11px] font-medium text-waiting ring-1 ring-waiting-line ring-inset">
                    <span aria-hidden className="size-1.5 rounded-full bg-waiting-dot" />
                    {t("list.draft")}
                  </span>
                ) : null}
              </span>
              <span className="mt-0.5 line-clamp-1 text-small leading-relaxed text-secondary">
                <Highlight text={second} ranges={rangesOf(second, query)} />
              </span>
              <span className="mt-1.5 flex flex-wrap gap-1 @xl:hidden">
                <Targets kinds={kindsOfEntry(entry)} info={kinds} />
              </span>
            </span>
          </button>
        </td>
        <td className="hidden px-4 py-3.5 @xl:table-cell">
          <span className="flex flex-wrap gap-1">
            <Targets kinds={kindsOfEntry(entry)} info={kinds} />
          </span>
        </td>
        <td className="hidden px-4 py-3 @2xl:table-cell">
          {document === null ? (
            <span className="text-small text-tertiary">—</span>
          ) : (
            <>
              <span
                className={
                  document.model === undefined || document.model === ""
                    ? "block truncate text-small text-tertiary"
                    : "block truncate text-small text-primary"
                }
                title={document.model}
              >
                {modelLabel(document.model)}
              </span>
              {effort === undefined ? null : (
                <span className="block text-[11px] text-secondary">{effortTag(effort)}</span>
              )}
            </>
          )}
        </td>
        <td className="hidden px-4 py-3 @5xl:table-cell">
          <StatsCell stats={stats} />
        </td>
        <td className="py-2.5 pr-3">
          <span className="flex justify-end gap-1.5">
            {document === null ? null : (
              <IconButton
                icon={Sparkles}
                variant="secondary"
                size="sm"
                label={t("list.editWithClaudeOf", { name: label })}
                href={hrefOf(editorRoute(entry.name, true))}
              />
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={SquarePen}
              href={hrefOf(editorRoute(entry.name))}
              aria-label={t("list.editOf", { name: label })}
            >
              <span className="hidden @xl:inline">{t("menu.edit")}</span>
            </Button>
          </span>
        </td>
      </tr>
      {unfolded ? (
        <tr id={details} className="bg-sunken">
          <td colSpan={5} className="px-4 pt-1 pb-5 @xl:pl-[4.75rem]">
            <AgentDetails
              entry={entry}
              runs={runs}
              stats={stats}
              kinds={kinds}
              callables={callables}
            />
          </td>
        </tr>
      ) : null}
    </>
  )
}

const Toolbar = ({
  entries,
  shown,
  filter,
  onChange,
  kinds,
}: {
  readonly entries: ReadonlyArray<AgentEntry>
  readonly shown: number
  readonly filter: ListFilter
  readonly onChange: QueryUpdate<ListFilter>
  readonly kinds: ReadonlyArray<TargetKindInfo>
}) => {
  const t = useT(AgentMessages)
  const kindLabel = useKindLabel(kinds)
  const iconOf = useKindIcon()
  const found = filterAgents(entries, { ...filter, kinds: [], withIssues: false })
  const counts = kindCounts(found)
  const problems = found.filter((entry) => entry.issues.length > 0).length
  const all = filter.kinds.length === 0 && !filter.withIssues
  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      <div className="w-full sm:w-72">
        <SearchField
          value={filter.query}
          onChange={(query) => onChange((now) => ({ ...now, query }))}
          placeholder={t("list.search")}
          aria-label={t("list.searchLabel")}
          pageSearch
        />
      </div>
      <fieldset className="flex flex-wrap gap-1.5">
        <legend className="sr-only">{t("list.kindsLabel")}</legend>
        <FilterButton
          label={t("list.all")}
          count={found.length}
          active={all}
          onClick={() => onChange((now) => ({ ...now, kinds: [], withIssues: false }))}
        />
        {[...counts.entries()].map(([kind, count]) => {
          const active = filter.kinds.length === 1 && filter.kinds[0] === kind && !filter.withIssues
          return (
            <FilterButton
              key={kind ?? "workspace"}
              label={kindLabel(kind)}
              icon={iconOf(kind)}
              count={count}
              active={active}
              onClick={() =>
                onChange((now) => ({ ...now, kinds: active ? [] : [kind], withIssues: false }))
              }
            />
          )
        })}
        {problems === 0 && !filter.withIssues ? null : (
          <FilterButton
            label={t("list.problems")}
            icon={TriangleAlert}
            count={problems}
            danger
            active={filter.withIssues}
            onClick={() =>
              onChange((now) => ({ ...now, kinds: [], withIssues: !filter.withIssues }))
            }
          />
        )}
      </fieldset>
      <p className="ml-auto text-small text-secondary tabular-nums">
        {shown === entries.length
          ? t("list.count", { count: entries.length })
          : t("list.countOf", { shown, total: entries.length })}
      </p>
    </div>
  )
}

/** No agent yet: the templates this project can use, or one written from scratch. */
const NoAgent = () => {
  const t = useT(AgentMessages)
  return (
    <section
      aria-labelledby="agents-empty-title"
      className="flex flex-col gap-4 rounded-2xl border border-dashed border-strong p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 id="agents-empty-title" className="text-heading font-semibold text-primary">
          {t("empty.title")}
        </h2>
        <p className="text-small text-secondary">{t("empty.description")}</p>
      </div>
      <TemplateGallery />
      <div>
        <Button variant="link" href={hrefOf(newRoute())}>
          {t("empty.fromScratch")}
        </Button>
      </div>
    </section>
  )
}

/**
 * `/p/agents`: my agents, to launch, change, duplicate or delete, each unfolded with what it does
 * and its last runs; the drafts I left; the last runs of every agent under them.
 */
export const AgentsPage = () => {
  usePageContext({ owner: PLUGIN_ID, kind: "page", fields: { page: pageField.technical("list") } })
  const t = useT(AgentMessages)
  const host = useHost()
  const agents = useAtomValue(agentsAtom)
  const runs = useAtomValue(agentRunsAtom)
  const catalog = useAtomValue(catalogAtom)
  const drafts = useAtomValue(agentDraftsAtom)
  const discardDraft = useAtomSet(discardAgentDraftAtom, { mode: "promiseExit" })
  const writing = useDraftsBeingWritten()
  const [saved, setSaved] = useAtom(savedAgentAtom)
  const [filter, setFilter] = useRouteQuery(FILTER_CODEC)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const kinds = AsyncResult.isSuccess(catalog) ? catalog.value.targetKinds : []
  const callables = AsyncResult.isSuccess(catalog) ? callablesOf(catalog.value) : []
  const byAgent = runsByAgent(AsyncResult.isSuccess(runs) ? runs.value : NO_RUNS)
  // Drafts as last read, kept through a failure; a failure with none read is told, not "no drafts".
  const draftList = AsyncResult.isSuccess(drafts)
    ? drafts.value
    : AsyncResult.isFailure(drafts)
      ? Option.match(drafts.previousSuccess, { onNone: () => [], onSome: (one) => one.value })
      : []
  const draftsFailure =
    AsyncResult.isFailure(drafts) && Option.isNone(drafts.previousSuccess) ? (
      <TextView text={causeTextOf(drafts.cause)} />
    ) : undefined

  useEffect(() => {
    if (saved === null) return
    const timeout = setTimeout(() => setSaved(null), SAVED_GLOW_MS)
    return () => clearTimeout(timeout)
  }, [saved, setSaved])

  const toggle = (name: string) =>
    setUnfolded((previous) => {
      const next = new Set(previous)
      if (!next.delete(name)) next.add(name)
      return next
    })

  return (
    <Page
      width="full"
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <>
              <Button variant="secondary" icon={Sparkles} href={hrefOf(newRoute({ claude: true }))}>
                {t("author.title")}
              </Button>
              <Button variant="secondary" icon={LayoutTemplate} href={hrefOf(templatesRoute())}>
                {t("page.fromTemplate")}
              </Button>
              <Button variant="primary" icon={Plus} href={hrefOf(newRoute())}>
                {t("page.new")}
              </Button>
            </>
          }
        />
      }
    >
      <div className="flex flex-col gap-8">
        <DraftsSection
          drafts={draftList}
          loading={AsyncResult.isInitial(drafts)}
          failure={draftsFailure}
          routeOf={(id) => draftRoute(id)}
          icon={Bot}
          originOf={(origin) =>
            origin.startsWith("template:")
              ? t("draft.fromTemplate", { id: origin.slice("template:".length) })
              : origin.startsWith("copy:")
                ? t("draft.copyOf", { name: origin.slice("copy:".length) })
                : null
          }
          writing={(id) => writing.has(id)}
          onDiscard={async (id) => {
            const exit = await discardDraft({ payload: { id } })
            if (Exit.isFailure(exit))
              host.toast({
                tone: "danger",
                title: AgentMessages.text("draft.discardFailed"),
                body: causeTextOf(exit.cause),
              })
          }}
          testId="agent-drafts"
        />
        <div className="@container min-w-0 flex-1">
          <AsyncContent
            state={loadableOf(agents)}
            skeleton={<ListSkeleton />}
            errorTitle={t("list.errorTitle")}
            isEmpty={(all) => all.length === 0}
            empty={<NoAgent />}
          >
            {(all) => {
              const shown = filterAgents(all, filter)
              const needle = filter.query.trim()
              return (
                <div className="flex flex-col gap-10">
                  <div className="flex flex-col gap-3">
                    <Toolbar
                      entries={all}
                      shown={shown.length}
                      filter={filter}
                      onChange={setFilter}
                      kinds={kinds}
                    />
                    {AsyncResult.isFailure(runs) ? (
                      <p role="status" className="text-small text-waiting">
                        {t("list.runsUnreadable")}
                      </p>
                    ) : null}
                    {shown.length === 0 ? (
                      <EmptyState
                        size="section"
                        framed
                        title={t("list.noMatch")}
                        primary={
                          <Button variant="secondary" onClick={() => setFilter(() => NO_FILTER)}>
                            {t("list.showAll")}
                          </Button>
                        }
                      />
                    ) : (
                      <div className="overflow-hidden rounded-xl border border-default bg-raised shadow-xs">
                        <table className="w-full table-fixed text-body">
                          <thead className="border-b border-default bg-sunken text-left text-small font-medium text-secondary">
                            <tr>
                              <th scope="col" className="py-2.5 pr-4 pl-11 font-medium">
                                {t("list.agent")}
                              </th>
                              <th
                                scope="col"
                                className="hidden w-52 px-4 py-2.5 font-medium @xl:table-cell"
                              >
                                {t("list.appliesTo")}
                              </th>
                              <th
                                scope="col"
                                className="hidden w-32 px-4 py-2.5 font-medium @2xl:table-cell"
                              >
                                {t("list.model")}
                              </th>
                              <th
                                scope="col"
                                className="hidden w-44 px-4 py-2.5 font-medium @5xl:table-cell"
                              >
                                {t("list.runs")}
                              </th>
                              <th scope="col" className="w-20 py-2.5 pr-3 @xl:w-32">
                                <span className="sr-only">{t("menu.edit")}</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-subtle">
                            {shown.map((entry) => (
                              <AgentRow
                                key={entry.name}
                                entry={entry}
                                runs={byAgent.get(entry.name) ?? NO_RUNS}
                                query={needle}
                                unfolded={unfolded.has(entry.name)}
                                onToggle={() => toggle(entry.name)}
                                glowing={saved === entry.name}
                                kinds={kinds}
                                callables={callables}
                              />
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                  <RecentRuns kind={AGENT_KIND} />
                </div>
              )
            }}
          </AsyncContent>
        </div>
      </div>
    </Page>
  )
}
