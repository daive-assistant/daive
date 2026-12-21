import { type CatalogSnapshot, type Issue, newDraftId, pageField } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  List,
  ListSkeleton,
  Menu,
  type MenuEntry,
  Page,
  PageHeader,
  PageNotFound,
} from "@daive/sdk/ui"
import {
  ClaudeWriting,
  catalogAtom,
  causeTextOf,
  DraftsSection,
  hrefOf,
  loadableOf,
  navigate,
  type PageProps,
  RecentRuns,
  useHost,
  usePageContext,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ChevronDown,
  FilePen,
  FileQuestion,
  History,
  LayoutTemplate,
  Plus,
  Sparkles,
  Trash2,
  TriangleAlert,
  Workflow,
} from "lucide-react"
import { useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { allSteps } from "../../shared/document.ts"
import type { WorkflowEntry } from "../../shared/rpcs.ts"
import { TEMPLATES } from "../../shared/templates.ts"
import { useDraftsBeingWritten } from "../components/AuthorDock.tsx"
import { RunPicker } from "../components/RunPicker.tsx"
import {
  benchesAtom,
  deleteWorkflowAtom,
  discardBenchAtom,
  openBenchAtom,
  PLUGIN_ID,
  workflowsAtom,
} from "../data/atoms.ts"
import { benchRoute, listRoute, newRoute, workflowRoute } from "../routes.ts"

/** The kind of action whose runs the list shows under it. */
const WORKFLOW_KIND = "workflow"

/** What a workflow starts from, in the catalog's words: its kinds of target, or none. */
const useStartsFrom = () => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const catalog = useAtomValue(catalogAtom)
  const snapshot: CatalogSnapshot | null = AsyncResult.isSuccess(catalog) ? catalog.value : null
  return (entry: WorkflowEntry): string => {
    const kinds = [...new Set((entry.document?.bindings ?? []).map((one) => one.kind))]
    if (kinds.length === 0) return t("list.noTarget")
    return kinds
      .map((kind) => {
        const info = snapshot?.targetKinds.find((one) => one.kind === kind)
        return info === undefined ? kind : text(info.label)
      })
      .join(", ")
  }
}

/** The first problem of a workflow, in words. */
const FirstIssue = ({ issues }: { readonly issues: ReadonlyArray<Issue> }) => {
  const [first] = issues
  if (first === undefined) return null
  return (
    <TextView
      text={{ key: first.code, ...(first.params === undefined ? {} : { params: first.params }) }}
    />
  )
}

/** One workflow of the list: its label, what it starts from, its steps, its last cost or problems. */
const WorkflowRow = ({
  entry,
  writing,
  onDelete,
}: {
  readonly entry: WorkflowEntry
  /** Claude is in a turn in the draft open on it. */
  readonly writing: boolean
  readonly onDelete: (entry: WorkflowEntry) => void
}) => {
  const t = useT(WorkflowsMessages)
  const startsFrom = useStartsFrom()
  const steps = entry.document === null ? 0 : allSteps(entry.document.steps).length
  const label = entry.document?.label.trim() || entry.name
  return (
    <div className="flex min-w-0 items-center gap-3" data-workflow={entry.name}>
      <Workflow aria-hidden className="size-4 shrink-0 text-secondary" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate font-medium text-primary">{label}</span>
        <span className="flex flex-wrap gap-x-3 text-small text-secondary">
          <span>{startsFrom(entry)}</span>
          <span>{t("list.steps", { count: steps })}</span>
          {entry.lastCostUsd === null ? null : (
            <span className="tabular-nums">
              {t("list.lastCost", { amount: entry.lastCostUsd })}
            </span>
          )}
          {entry.draft === null ? null : (
            <span className="inline-flex items-center gap-1">
              <FilePen aria-hidden className="size-3" />
              {t("list.draftsOpen", { count: 1 })}
            </span>
          )}
          {writing ? <ClaudeWriting /> : null}
        </span>
      </span>
      {entry.issues.length === 0 ? null : (
        <Badge tone="danger" icon={TriangleAlert}>
          {t("list.problems", { count: entry.issues.length })}
          {": "}
          <FirstIssue issues={entry.issues} />
        </Badge>
      )}
      <Button
        variant="ghost"
        icon={Trash2}
        aria-label={t("list.delete")}
        title={t("list.delete")}
        onClick={(event) => {
          event.stopPropagation()
          onDelete(entry)
        }}
      />
    </div>
  )
}

/** Asks before a workflow's file leaves the project, and says how it went. */
const DeleteDialog = ({
  deleting,
  onClose,
}: {
  readonly deleting: WorkflowEntry | null
  readonly onClose: () => void
}) => {
  const t = useT(WorkflowsMessages)
  const host = useHost()
  const remove = useAtomSet(deleteWorkflowAtom, { mode: "promiseExit" })
  return (
    <ConfirmDialog
      open={deleting !== null}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      tone="danger"
      title={deleting === null ? "" : t("list.deleteConfirm", { name: deleting.name })}
      body={
        deleting === null ? null : (
          <code className="font-mono text-mono-sm text-secondary">{`workflows/${deleting.name}.json`}</code>
        )
      }
      confirmLabel={t("list.delete")}
      onConfirm={async () => {
        if (deleting === null) return
        const name = deleting.name
        const exit = await remove({ payload: { name } })
        if (Exit.isFailure(exit)) throw exit.cause
        host.toast({ tone: "success", title: WorkflowsMessages.text("list.deleted", { name }) })
      }}
      describeError={(cause) =>
        Cause.isCause(cause) ? <TextView text={causeTextOf(cause)} /> : null
      }
    />
  )
}

/**
 * `/p/workflows`: my workflows, each with what it starts from, its steps and what its last run
 * cost, or what is wrong with its file; the last runs of every workflow under them.
 */
export const WorkflowsPage = () => {
  usePageContext({ owner: PLUGIN_ID, kind: "page", fields: { page: pageField.technical("list") } })
  const t = useT(WorkflowsMessages)
  const text = useText()
  const host = useHost()
  const workflows = useAtomValue(workflowsAtom)
  const benches = useAtomValue(benchesAtom)
  const discard = useAtomSet(discardBenchAtom, { mode: "promiseExit" })
  const openBench = useAtomSet(openBenchAtom, { mode: "promiseExit" })
  const [deleting, setDeleting] = useState<WorkflowEntry | null>(null)
  const [picking, setPicking] = useState(false)
  const [menu, setMenu] = useState(false)
  const beingWritten = useDraftsBeingWritten()
  useShortcut(
    {
      id: "workflows.new",
      keys: ["n"],
      scope: "list",
      group: WorkflowsMessages.text("page.title"),
      label: WorkflowsMessages.text("page.new"),
      run: () => setMenu(true),
    },
    [],
  )
  // A workflow opens on its bench: the draft open on it, or a new one from its file. A file
  // that is not a workflow opens on its page, which says what is wrong with it.
  const open = async (entry: WorkflowEntry) => {
    if (entry.document === null) {
      navigate(workflowRoute(entry.name))
      return
    }
    const exit = await openBench({
      payload: {
        id: entry.draft ?? newDraftId(Date.now(), Math.random()),
        from: { _tag: "Workflow", name: entry.name },
      },
    })
    if (Exit.isFailure(exit)) {
      host.toast({ tone: "danger", title: WorkflowsMessages.text("list.openFailed") })
      return
    }
    navigate(benchRoute(exit.value.id))
  }
  const templates: ReadonlyArray<MenuEntry> =
    TEMPLATES.length === 0
      ? []
      : [
          { type: "label", key: "templates", label: t("page.templates") },
          ...TEMPLATES.map(
            (template): MenuEntry => ({
              key: `template:${template.id}`,
              label: text(template.label),
              description: text(template.description),
              icon: LayoutTemplate,
              href: hrefOf(newRoute({ template: template.id })),
            }),
          ),
        ]
  const items: ReadonlyArray<MenuEntry> = [
    { key: "empty", label: t("page.newEmpty"), icon: Plus, href: hrefOf(newRoute()) },
    {
      key: "run",
      label: t("page.newFromRun"),
      icon: History,
      onSelect: () => setPicking(true),
    },
    ...templates,
  ]
  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                icon={Sparkles}
                onClick={() => navigate(newRoute({ claude: true }))}
              >
                {t("page.createWithClaude")}
              </Button>
              <Menu
                aria-label={t("page.new")}
                open={menu}
                onOpenChange={setMenu}
                align="end"
                items={items}
                trigger={
                  <Button variant="primary" iconEnd={ChevronDown} shortcut="n" showShortcut>
                    {t("page.new")}
                  </Button>
                }
              />
            </div>
          }
        />
      }
    >
      <div className="flex flex-col gap-10">
        <DraftsSection
          drafts={AsyncResult.isSuccess(benches) ? benches.value : []}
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
          skeleton={<ListSkeleton rows={4} />}
          errorTitle={t("list.errorTitle")}
          isEmpty={(all) => all.length === 0}
          empty={
            <EmptyState
              icon={Workflow}
              size="hero"
              title={t("list.empty")}
              description={t("list.emptyDescription")}
              primary={
                <Button variant="primary" icon={History} onClick={() => setPicking(true)}>
                  {t("list.pickRun")}
                </Button>
              }
              secondary={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="secondary" icon={Plus} onClick={() => navigate(newRoute())}>
                    {t("page.newEmpty")}
                  </Button>
                  <Button
                    variant="secondary"
                    icon={Sparkles}
                    onClick={() => navigate(newRoute({ claude: true }))}
                  >
                    {t("page.createWithClaude")}
                  </Button>
                </div>
              }
            />
          }
        >
          {(all) => (
            <List
              aria-label={t("list.label")}
              variant="card"
              items={all}
              getKey={(entry) => entry.name}
              onOpen={(entry) => void open(entry)}
              renderRow={(entry) => (
                <WorkflowRow
                  entry={entry}
                  writing={entry.draft !== null && beingWritten.has(entry.draft)}
                  onDelete={setDeleting}
                />
              )}
            />
          )}
        </AsyncContent>
        <RecentRuns kind={WORKFLOW_KIND} />
      </div>
      <DeleteDialog deleting={deleting} onClose={() => setDeleting(null)} />
      <RunPicker open={picking} onOpenChange={setPicking} />
    </Page>
  )
}

/** The workflow is not in the project (deleted, renamed, or a link from elsewhere). */
const NotFound = ({ name }: { readonly name: string }) => {
  const t = useT(WorkflowsMessages)
  return (
    <PageNotFound
      title={t("list.notFound", { name })}
      description={t("list.notFoundDescription")}
      icon={FileQuestion}
      back={{ label: t("list.back"), href: hrefOf(listRoute()) }}
    />
  )
}

/** `/p/workflows/w/:name`: one workflow, its steps in order and what is wrong with it. */
export const WorkflowPage = ({ params }: PageProps) => {
  const name = params.name ?? ""
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("workflow") },
  })
  const t = useT(WorkflowsMessages)
  const text = useText()
  const workflows = useAtomValue(workflowsAtom)
  const found = AsyncResult.isSuccess(workflows)
    ? workflows.value.find((one) => one.name === name)
    : undefined
  if (AsyncResult.isSuccess(workflows) && found === undefined) return <NotFound name={name} />
  return (
    <Page
      header={
        <PageHeader
          title={found?.document?.label ?? name}
          documentTitle={found?.document?.label ?? name}
          description={found?.document?.description}
          breadcrumb={[{ label: t("page.title"), href: hrefOf(listRoute()) }]}
        />
      }
    >
      <AsyncContent
        state={loadableOf(workflows)}
        skeleton={<ListSkeleton rows={4} />}
        errorTitle={t("list.errorTitle")}
      >
        {() =>
          found === undefined ? null : (
            <div className="flex flex-col gap-6">
              <code className="font-mono text-mono-sm text-secondary">{found.file}</code>
              {found.issues.length === 0 ? null : (
                <ul className="flex flex-col gap-1" aria-label={t("workflow.problems")}>
                  {found.issues.map((issue) => (
                    <li
                      key={`${issue.code}@${issue.at ?? ""}`}
                      className="flex items-center gap-2 text-small text-danger"
                    >
                      <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
                      <TextView
                        text={{
                          key: issue.code,
                          ...(issue.params === undefined ? {} : { params: issue.params }),
                        }}
                      />
                      {issue.at === undefined ? null : (
                        <code className="font-mono text-mono-sm text-secondary">{issue.at}</code>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <ol className="flex flex-col gap-1" aria-label={t("workflow.steps")}>
                {(found.document === null ? [] : allSteps(found.document.steps)).map(
                  ({ step, within }) => (
                    <li
                      key={step.id}
                      className="flex items-center gap-2 text-small"
                      style={{ paddingLeft: `${within.length * 1.25}rem` }}
                    >
                      <Badge tone="neutral">
                        {text(WorkflowsMessages.text(`step.${step.kind}`))}
                      </Badge>
                      <span className="text-primary">{step.label ?? step.id}</span>
                    </li>
                  ),
                )}
              </ol>
            </div>
          )
        }
      </AsyncContent>
    </Page>
  )
}
