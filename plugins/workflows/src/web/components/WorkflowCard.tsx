import { issueText, newDraftId, subjectKey } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Badge,
  Button,
  Card,
  Chip,
  downloadText,
  IconButton,
  IssueList,
  Menu,
  type MenuEntry,
  TwoStepButton,
} from "@daive/sdk/ui"
import {
  ClaudeWriting,
  causeTextOf,
  hrefOf,
  navigate,
  SchemaFitBadge,
  useHost,
  useTargetKindIcon,
} from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import {
  CircleCheck,
  Copy,
  Download,
  Ellipsis,
  FilePen,
  History,
  Play,
  Sparkles,
  SquarePen,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { allSteps, printDocument } from "../../shared/document.ts"
import type { WorkflowEntry } from "../../shared/rpcs.ts"
import { deleteWorkflowAtom, openBenchAtom } from "../data/atoms.ts"
import { kindsOf } from "../model/list.ts"
import { benchRoute, workflowRoute } from "../routes.ts"
import { launchKindsOf, useLaunchOn } from "./LaunchOn.tsx"

/** The kind of action a workflow is launched as. */
const WORKFLOW_KIND = "workflow"

/** How many problems of an unreadable file its card lists. */
const LISTED_ISSUES = 3

/** What else can be done with a workflow: writing it with Claude, a copy, its file, its runs. */
const CardMenu = ({ entry, title }: { readonly entry: WorkflowEntry; readonly title: string }) => {
  const t = useT(WorkflowsMessages)
  const host = useHost()
  const openBench = useAtomSet(openBenchAtom, { mode: "promiseExit" })
  const { document, name } = entry
  const duplicate = async () => {
    const exit = await openBench({
      payload: { id: newDraftId(Date.now(), Math.random()), from: { _tag: "Copy", name } },
    })
    if (Exit.isSuccess(exit)) navigate(benchRoute(exit.value.id))
    else host.toast({ tone: "danger", title: WorkflowsMessages.text("list.openFailed") })
  }
  const items: ReadonlyArray<MenuEntry> = [
    ...(document === null
      ? []
      : ([
          {
            key: "claude",
            label: t("list.editWithClaude"),
            icon: Sparkles,
            href: hrefOf(editRouteOf(entry, true)),
          },
          {
            key: "duplicate",
            label: t("list.duplicate"),
            icon: Copy,
            onSelect: () => void duplicate(),
          },
          {
            key: "download",
            label: t("list.download"),
            icon: Download,
            onSelect: () =>
              downloadText(`${name}.json`, "application/json", printDocument(document)),
          },
        ] satisfies ReadonlyArray<MenuEntry>)),
    {
      key: "runs",
      label: t("list.runs"),
      icon: History,
      href: hrefOf(`/runs?action=${subjectKey({ kind: WORKFLOW_KIND, name })}`),
    },
  ]
  return (
    <Menu
      aria-label={t("list.more", { name: title })}
      align="start"
      items={items}
      trigger={<IconButton icon={Ellipsis} size="sm" label={t("list.more", { name: title })} />}
    />
  )
}

/** Where a workflow is edited: its draft when one is open on it, else its file. */
const editRouteOf = (entry: WorkflowEntry, claude = false): string =>
  `${entry.draft === null ? workflowRoute(entry.name) : benchRoute(entry.draft)}${
    claude ? "?claude=1" : ""
  }`

/**
 * One workflow of the list: its label and what it does, whether it is ready, what it starts from
 * and its size; under them Delete, Edit, Launch. A file that does not read shows its problems.
 */
export const WorkflowCard = ({
  entry,
  kindLabel,
  writing,
}: {
  readonly entry: WorkflowEntry
  /** A kind of target in the catalog's words. */
  readonly kindLabel: (kind: string) => string
  /** Claude is in a turn in the draft open on it. */
  readonly writing: boolean
}) => {
  const t = useT(WorkflowsMessages)
  const host = useHost()
  const iconOf = useTargetKindIcon()
  const remove = useAtomSet(deleteWorkflowAtom, { mode: "promiseExit" })
  const launchOn = useLaunchOn()
  const [removing, setRemoving] = useState(false)
  const { document, issues, name } = entry
  const title = document?.label.trim() || name
  const kinds = kindsOf(entry)
  const deleteIt = async () => {
    setRemoving(true)
    const exit = await remove({ payload: { name } })
    setRemoving(false)
    host.toast(
      Exit.isSuccess(exit)
        ? { tone: "success", title: WorkflowsMessages.text("list.deleted", { name }) }
        : {
            tone: "danger",
            title: WorkflowsMessages.text("list.deleteFailed"),
            body: causeTextOf(exit.cause),
          },
    )
  }
  return (
    <Card
      padding="none"
      className="h-full [&>div]:flex [&>div]:flex-1 [&>div]:flex-col"
      data-workflow={name}
    >
      <a
        href={hrefOf(editRouteOf(entry))}
        className="flex flex-1 flex-col gap-3 p-4 transition-colors duration-fast hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        <span className="flex min-w-0 items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block truncate text-body font-medium text-primary" title={title}>
              {title}
            </span>
            <span className="mt-0.5 line-clamp-2 text-small text-secondary">
              {document === null
                ? `workflows/${name}.json`
                : (document.description ?? t("list.noDescription"))}
            </span>
          </span>
          {document === null ? (
            <Badge tone="danger" icon={TriangleAlert}>
              {t("list.unreadable")}
            </Badge>
          ) : issues.length > 0 ? (
            <Badge tone="danger" icon={TriangleAlert}>
              {t("list.problems", { count: issues.length })}
            </Badge>
          ) : (
            <Badge tone="success" icon={CircleCheck}>
              {t("list.ready")}
            </Badge>
          )}
        </span>
        {issues.length === 0 ? null : (
          <IssueList
            issues={issues
              .slice(0, LISTED_ISSUES)
              .map((issue, index) => <TextView key={index} text={issueText(issue)} />)}
          />
        )}
        {document === null ? null : (
          <span className="mt-auto flex flex-wrap items-center gap-1.5">
            {kinds.map((kind) => (
              <Chip key={kind} icon={iconOf(kind)}>
                {kindLabel(kind)}
              </Chip>
            ))}
            {kinds.length === 0 ? <Chip icon={Play}>{t("editor.byItself")}</Chip> : null}
            <span className="px-0.5 text-small text-tertiary">
              {t("list.steps", { count: allSteps(document.steps).length })}
            </span>
            {entry.draft === null ? null : (
              <Chip icon={FilePen} tone="warning">
                {t("list.draftsOpen", { count: 1 })}
              </Chip>
            )}
            <SchemaFitBadge holder={subjectKey({ kind: WORKFLOW_KIND, name })} />
            {writing ? <ClaudeWriting /> : null}
            {entry.lastCostUsd === null ? null : (
              <span className="ml-auto text-small text-tertiary tabular-nums">
                {t("list.lastCost", { amount: entry.lastCostUsd })}
              </span>
            )}
          </span>
        )}
      </a>
      <div className="flex items-center gap-2 border-t border-subtle px-3 py-2">
        <CardMenu entry={entry} title={title} />
        <span className="flex-1" />
        <TwoStepButton
          size="sm"
          icon={Trash2}
          label={t("list.delete")}
          confirmLabel={t("list.confirmDelete")}
          windowMs={6_000}
          pending={removing}
          onConfirm={() => void deleteIt()}
        />
        <Button variant="secondary" size="sm" icon={SquarePen} href={hrefOf(editRouteOf(entry))}>
          {t(document === null ? "list.fix" : "list.edit")}
        </Button>
        <Button
          variant="primary"
          size="sm"
          icon={Play}
          disabledReason={
            document === null || issues.length > 0 ? t("list.cannotLaunch") : undefined
          }
          onClick={() =>
            launchOn.launch(
              { targets: [], subject: { kind: WORKFLOW_KIND, name } },
              document === null ? [] : launchKindsOf(document),
            )
          }
        >
          {t("list.launch")}
        </Button>
      </div>
      {launchOn.dialog}
    </Card>
  )
}
