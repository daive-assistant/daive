import { type CatalogSnapshot, pageField } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  EmptyState,
  FilterButton,
  IconButton,
  Menu,
  Page,
  PageHeader,
  SearchField,
  Section,
  Skeleton,
} from "@daive/sdk/ui"
import {
  catalogAtom,
  causeTextOf,
  DraftsSection,
  hrefOf,
  loadableOf,
  navigate,
  RecentRuns,
  usePageContext,
  useShortcut,
  useTargetKindIcon,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Ellipsis, FilePen, History, Play, Plus, SearchX, Sparkles, Workflow } from "lucide-react"
import { useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { WorkflowEntry } from "../../shared/rpcs.ts"
import { TEMPLATES } from "../../shared/templates.ts"
import { useDraftsBeingWritten } from "../components/AuthorDock.tsx"
import { RunPicker } from "../components/RunPicker.tsx"
import { TemplateGallery } from "../components/TemplateGallery.tsx"
import { WorkflowCard } from "../components/WorkflowCard.tsx"
import { benchesAtom, discardBenchAtom, PLUGIN_ID, workflowsAtom } from "../data/atoms.ts"
import { filterWorkflows, type KindFilter, kindChoices } from "../model/list.ts"
import { benchRoute, newRoute } from "../routes.ts"

/** The kind of action whose runs the list shows under it. */
const WORKFLOW_KIND = "workflow"

const CardsSkeleton = () => (
  <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
    {[0, 1, 2, 3].map((one) => (
      <Skeleton key={one} className="h-[168px] w-full rounded-xl" />
    ))}
  </div>
)

const sameFilter = (a: KindFilter, b: KindFilter): boolean =>
  typeof a === "string" || typeof b === "string" ? a === b : a.kind === b.kind

/** The cards of my workflows, and above them what narrows them. */
const MyWorkflows = ({
  entries,
  kindLabel,
}: {
  readonly entries: ReadonlyArray<WorkflowEntry>
  readonly kindLabel: (kind: string) => string
}) => {
  const t = useT(WorkflowsMessages)
  const iconOf = useTargetKindIcon()
  const beingWritten = useDraftsBeingWritten()
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<KindFilter>("all")
  const choices = kindChoices(entries)
  // The last workflow of a kind left while it was asked: every workflow again.
  const asked = choices.some((one) => sameFilter(one.filter, filter)) ? filter : "all"
  const shown = filterWorkflows(entries, query, asked)
  return (
    <Section title={t("list.mine")} count={entries.length}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            className="w-full"
            pageSearch
            value={query}
            onChange={setQuery}
            placeholder={t("list.search")}
            aria-label={t("list.search")}
            count={t("list.shown", { shown: shown.length, count: entries.length })}
          />
          {choices.map(({ filter: one, count }) => (
            <FilterButton
              key={typeof one === "string" ? one : `kind:${one.kind}`}
              active={sameFilter(one, asked)}
              count={count}
              {...(one === "all" ? {} : { icon: one === "itself" ? Play : iconOf(one.kind) })}
              label={
                one === "all"
                  ? t("list.all")
                  : one === "itself"
                    ? t("editor.byItself")
                    : kindLabel(one.kind)
              }
              onClick={() => setFilter(one)}
            />
          ))}
        </div>
        {shown.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title={t("list.nothing")}
            primary={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setQuery("")
                  setFilter("all")
                }}
              >
                {t("list.clear")}
              </Button>
            }
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3 @2xl:grid-cols-2">
            {shown.map((entry) => (
              <li key={entry.name} className="min-w-0">
                <WorkflowCard
                  entry={entry}
                  kindLabel={kindLabel}
                  writing={entry.draft !== null && beingWritten.has(entry.draft)}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Section>
  )
}

/**
 * `/p/workflows`: my workflows as cards, each with what it starts from and whether it is ready;
 * the drafts not kept yet, the templates to start from, and the last runs of every workflow.
 */
export const WorkflowsPage = () => {
  usePageContext({ owner: PLUGIN_ID, kind: "page", fields: { page: pageField.technical("list") } })
  const t = useT(WorkflowsMessages)
  const text = useText()
  const workflows = useAtomValue(workflowsAtom)
  const retry = useAtomRefresh(workflowsAtom)
  const benches = useAtomValue(benchesAtom)
  const read = useAtomValue(catalogAtom)
  const catalog: CatalogSnapshot | null = AsyncResult.isSuccess(read) ? read.value : null
  const discard = useAtomSet(discardBenchAtom, { mode: "promiseExit" })
  const [picking, setPicking] = useState(false)
  const beingWritten = useDraftsBeingWritten()
  const kindLabel = (kind: string): string => {
    const info = catalog?.targetKinds.find((one) => one.kind === kind)
    return info === undefined ? kind : text(info.label)
  }
  useShortcut(
    {
      id: "workflows.new",
      keys: ["n"],
      scope: "list",
      group: WorkflowsMessages.text("page.title"),
      label: WorkflowsMessages.text("page.new"),
      run: () => navigate(newRoute()),
    },
    [],
  )
  // The draft of a workflow of mine is on its card; the others are not kept yet.
  const onCards = new Set(
    AsyncResult.isSuccess(workflows) ? workflows.value.map((one) => one.draft) : [],
  )
  const drafts = (AsyncResult.isSuccess(benches) ? benches.value : []).filter(
    (one) => !onCards.has(one.id),
  )
  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <div className="flex items-center gap-2">
              <Menu
                aria-label={t("page.more")}
                align="end"
                items={[
                  {
                    key: "run",
                    label: t("page.newFromRun"),
                    icon: History,
                    onSelect: () => setPicking(true),
                  },
                ]}
                trigger={<IconButton icon={Ellipsis} label={t("page.more")} />}
              />
              <Button variant="secondary" icon={Sparkles} href={hrefOf(newRoute({ claude: true }))}>
                {t("page.createWithClaude")}
              </Button>
              <Button
                variant="primary"
                icon={Plus}
                shortcut="n"
                showShortcut
                href={hrefOf(newRoute())}
              >
                {t("page.new")}
              </Button>
            </div>
          }
        />
      }
    >
      <div className="flex flex-col gap-10">
        <DraftsSection
          drafts={drafts}
          loading={AsyncResult.isInitial(benches)}
          failure={
            AsyncResult.isFailure(benches) ? (
              <TextView text={causeTextOf(benches.cause)} />
            ) : undefined
          }
          routeOf={benchRoute}
          onDiscard={(id) => {
            void discard({ payload: { id } })
          }}
          icon={FilePen}
          writing={(id) => beingWritten.has(id)}
        />
        <AsyncContent
          state={loadableOf(workflows)}
          skeleton={<CardsSkeleton />}
          errorTitle={t("list.errorTitle")}
          onRetry={retry}
          isEmpty={(all) => all.length === 0}
          empty={
            <EmptyState
              icon={Workflow}
              size="hero"
              title={t("list.empty")}
              description={t("list.emptyDescription")}
              primary={
                <Button variant="primary" icon={Plus} href={hrefOf(newRoute())}>
                  {t("page.new")}
                </Button>
              }
              secondary={
                <Button variant="secondary" icon={History} onClick={() => setPicking(true)}>
                  {t("page.newFromRun")}
                </Button>
              }
            />
          }
        >
          {(all) => <MyWorkflows entries={all} kindLabel={kindLabel} />}
        </AsyncContent>
        {TEMPLATES.length === 0 ? null : (
          <Section title={t("list.templates")} description={t("list.templatesHelp")}>
            <TemplateGallery catalog={catalog} />
          </Section>
        )}
        <RecentRuns kind={WORKFLOW_KIND} />
      </div>
      <RunPicker open={picking} onOpenChange={setPicking} />
    </Page>
  )
}
