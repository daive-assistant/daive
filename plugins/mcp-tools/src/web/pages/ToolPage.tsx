import { issueText, pageField } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Badge,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormActionBar,
  KindIcon,
  Page,
  PageHeader,
  PageNotFound,
  RelativeTime,
  Section,
  SkeletonText,
  toast,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  navigate,
  type PageProps,
  runMarkOf,
  SessionLink,
  StateMark,
  usePageContext,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowUpRight,
  Check,
  FileClock,
  FileQuestion,
  Globe,
  Hand,
  PenLine,
  TriangleAlert,
  Undo2,
  Users,
  Wrench,
} from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { ToolsMessages } from "../../messages.ts"
import { parametersOf } from "../../shared/modelView.ts"
import type { ToolEntry, ToolsState } from "../../shared/rpcs.ts"
import { modelNameOf, type ToolDocument } from "../../shared/tool.ts"
import { DefinitionForm } from "../components/DefinitionForm.tsx"
import { ModelPreview } from "../components/ModelPreview.tsx"
import { ScriptTile } from "../components/ScriptTile.tsx"
import { ToolBadges } from "../components/ToolBadges.tsx"
import { TryPanel } from "../components/TryPanel.tsx"
import {
  acceptToolAtom,
  callsAtom,
  deleteToolAtom,
  saveToolAtom,
  toolsAtom,
  usersAtom,
} from "../data/atoms.ts"
import {
  cleanDocument,
  type Draft,
  draftIssues,
  groupsOf,
  isDirty,
  isGiven,
  labelOf,
} from "../model/tools.ts"
import { listHref, PLUGIN_ID, scriptHref, toolRoute } from "../routes.ts"

/** Its script: its name, what it gives back, what it writes without a card. */
const ScriptCard = ({ tool, name }: { readonly tool: ToolEntry; readonly name: string }) => {
  const t = useT(ToolsMessages)
  const { script } = tool
  if (script === null) {
    return (
      <Banner tone="danger" icon={FileQuestion}>
        {t("tool.scriptGone", { script: name })}
      </Banner>
    )
  }
  return (
    <Card>
      <div className="flex flex-col gap-3" data-testid="tools-script">
        <div className="flex items-start gap-2.5">
          <ScriptTile script={script.name} size={28} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium text-primary">
              <TextView text={script.label} />
            </span>
            <span className="truncate font-mono text-mono-sm text-tertiary">{script.name}</span>
          </div>
        </div>
        <p className="text-small text-secondary">{script.description}</p>
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1 text-small">
          <dt className="text-tertiary">{t("tool.outputs")}</dt>
          <dd className="font-mono text-mono-sm break-words text-secondary">
            {script.outputs.length === 0
              ? t("tool.noOutputs")
              : script.outputs.map((one) => one.name).join(", ")}
          </dd>
          {script.writes.length === 0 ? null : (
            <>
              <dt className="text-tertiary">{t("tool.writes")}</dt>
              <dd className="font-mono text-mono-sm break-words text-secondary">
                {script.writes.map((one) => one.function).join(", ")}
              </dd>
            </>
          )}
        </dl>
      </div>
    </Card>
  )
}

/** Who has it: every session when it is everywhere, else those of the actions that name it. */
const UsedBy = ({ tool }: { readonly tool: ToolEntry }) => {
  const t = useT(ToolsMessages)
  const users = useAtomValue(usersAtom).get(tool.name) ?? []
  const everywhere = tool.document?.everywhere === true
  return (
    <Section title={t("tool.usedBy")} count={users.length === 0 ? undefined : users.length}>
      <div className="flex flex-col gap-2">
        {isGiven(tool) ? null : (
          <p className="flex items-start gap-2 text-small text-waiting">
            <Hand aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t("tool.usedByWaiting")}
          </p>
        )}
        {everywhere && isGiven(tool) ? (
          <p className="flex items-start gap-2 text-small text-secondary">
            <Globe aria-hidden className="mt-0.5 size-3.5 shrink-0 text-accent" />
            {t("tool.usedByEverywhere")}
          </p>
        ) : null}
        {users.length > 0 ? (
          <ul className="flex flex-col divide-y divide-subtle overflow-hidden rounded-lg border border-subtle">
            {users.map(({ subject, label }) => (
              <li
                key={`${subject.kind}:${subject.name}`}
                className="flex min-w-0 items-center gap-2 px-3 py-2"
              >
                <Badge tone="neutral" variant="outline">
                  {subject.kind}
                </Badge>
                <span className="min-w-0 flex-1 truncate text-small text-primary">
                  <TextView text={label} />
                </span>
                <code className="truncate font-mono text-mono-sm text-tertiary">
                  {subject.name}
                </code>
              </li>
            ))}
          </ul>
        ) : everywhere ? null : (
          <p className="flex items-start gap-2 rounded-lg border border-dashed border-subtle px-3 py-2.5 text-small text-tertiary">
            <Users aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            {t("tool.usedByNone")}
          </p>
        )}
      </div>
    </Section>
  )
}

/** How many calls the page shows. */
const CALLS_SHOWN = 10

/** Its latest calls: how each ended, when, its run and its session. */
const RecentCalls = ({ tool }: { readonly tool: ToolEntry }) => {
  const t = useT(ToolsMessages)
  const calls = useAtomValue(callsAtom).get(tool.name) ?? []
  return (
    <Section title={t("tool.recent")} count={calls.length === 0 ? undefined : calls.length}>
      {calls.length === 0 ? (
        <p className="text-small text-tertiary">{t("tool.recentNone")}</p>
      ) : (
        <ul className="flex flex-col gap-1" data-testid="tools-calls">
          {calls.slice(0, CALLS_SHOWN).map(({ run, session }) => (
            <li
              key={run.id}
              className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-small hover:bg-hover"
            >
              <StateMark {...runMarkOf(run)} size="sm" />
              <span className="min-w-0 flex-1 truncate">
                <SessionLink session={session} />
              </span>
              <span className="shrink-0 text-caption text-tertiary">
                <RelativeTime at={run.createdAt} />
              </span>
              <a
                href={hrefOf(`/runs/${run.id}`)}
                className="shrink-0 rounded-sm text-tertiary hover:text-accent focus-visible:outline-2 focus-visible:outline-focus"
                aria-label={t("tool.openRun")}
                title={t("tool.openRun")}
              >
                <ArrowUpRight aria-hidden className="size-3.5" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

/** What keeps the sessions from having it, or makes each call ask: said first on its page. */
const Standing = ({ tool }: { readonly tool: ToolEntry }) => {
  const t = useT(ToolsMessages)
  const accept = useAtomSet(acceptToolAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  if (tool.issues.length > 0) {
    return (
      <Banner tone="danger" icon={TriangleAlert}>
        <span className="font-medium">{t("tool.unavailable")}</span>
        <ul className="flex list-disc flex-col gap-0.5 pl-4">
          {tool.issues.map((issue, index) => (
            <li key={index} className="break-words">
              <TextView text={issueText(issue)} />
            </li>
          ))}
        </ul>
      </Banner>
    )
  }
  if (tool.standing !== "accepted") {
    const onAccept = async () => {
      setPending(true)
      setFailure(null)
      const exit = await accept({ payload: { name: tool.name, sight: tool.sight } })
      setPending(false)
      if (Exit.isFailure(exit)) setFailure(<TextView text={causeTextOf(exit.cause)} />)
      else toast({ tone: "success", icon: Check, title: t("tool.accepted", { name: tool.name }) })
    }
    const isNew = tool.standing === "new"
    return (
      <Banner
        tone="waiting"
        icon={Hand}
        actions={
          <Button
            size="sm"
            variant="primary"
            icon={Check}
            pending={pending}
            onClick={() => void onAccept()}
          >
            {t("tool.accept")}
          </Button>
        }
      >
        <span className="font-medium">{t(isNew ? "tool.new" : "tool.standingChanged")}</span>
        <span className="block">{t(isNew ? "tool.newHelp" : "tool.standingChangedHelp")}</span>
        {failure === null ? null : (
          <span className="block text-danger" role="alert">
            {failure}
          </span>
        )}
      </Banner>
    )
  }
  if (tool.script?.approved === false) {
    return (
      <Banner
        tone="warning"
        icon={FileClock}
        actions={
          <Button size="sm" variant="secondary" href={scriptHref(tool.script.name)}>
            {t("tool.editScript")}
          </Button>
        }
      >
        <span className="font-medium">{t("tool.scriptChanged")}</span>
        <span className="block">{t("tool.scriptChangedHelp")}</span>
      </Banner>
    )
  }
  return null
}

/** A tool whose file reads: its definition, a try, what Claude sees, who has it, its calls. */
const ToolView = ({
  tool,
  document,
  state,
}: {
  readonly tool: ToolEntry
  readonly document: ToolDocument
  readonly state: ToolsState
}) => {
  const t = useT(ToolsMessages)
  const text = useText()
  const users = useAtomValue(usersAtom).get(tool.name) ?? []
  const save = useAtomSet(saveToolAtom, { mode: "promiseExit" })
  const remove = useAtomSet(deleteToolAtom, { mode: "promiseExit" })
  const saved: Draft = { name: tool.name, document }
  const [draft, setDraft] = useState<Draft>(saved)
  const [base, setBase] = useState({ digest: tool.digest, saved })
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  const [removing, setRemoving] = useState(false)
  const dirty = isDirty(draft, base.saved)
  const changedUnder = base.digest !== tool.digest

  const follow = () => {
    setDraft({ name: tool.name, document })
    setBase({ digest: tool.digest, saved: { name: tool.name, document } })
    setFailure(null)
  }
  // Changed on disk while I typed nothing: the form follows it.
  useEffect(() => {
    if (!dirty && changedUnder) follow()
  })

  const { script } = tool
  const issues = draftIssues(
    draft,
    script,
    new Set(state.tools.map((one) => one.name).filter((name) => name !== tool.name)),
    (name) => ToolsMessages.text("refused.exists", { name }),
  )
  const [issue] = issues
  const parameters = script === null ? [] : parametersOf(script, draft.document.parameters)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "tool",
    fields: {
      script: pageField.reference(document.script),
      everywhere: pageField.technical(document.everywhere === true),
      parameters: pageField.technical(parameters.length),
      standing: pageField.technical(tool.standing),
      issues: pageField.technical(tool.issues.length),
    },
  })

  const onSave = async () => {
    setPending(true)
    setFailure(null)
    const exit = await save({
      payload: {
        previous: tool.name,
        name: draft.name,
        document: cleanDocument(draft.document),
        base: base.digest,
      },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setFailure(<TextView text={causeTextOf(exit.cause)} />)
      return
    }
    const next: Draft = { name: exit.value.name, document: exit.value.document ?? draft.document }
    setBase({ digest: exit.value.digest, saved: next })
    setDraft(next)
    toast({ tone: "success", icon: Wrench, title: t("tool.saved", { name: next.name }) })
    if (next.name !== tool.name) navigate(toolRoute(next.name))
  }

  return (
    <Page
      header={
        <PageHeader
          size="detail"
          breadcrumb={[{ label: t("tool.back"), href: listHref() }]}
          leading={
            <KindIcon
              icon={Wrench}
              tint={isGiven(tool) ? "violet" : "zinc"}
              size={36}
              label={t("nav")}
            />
          }
          title={labelOf(tool)}
          documentTitle={labelOf(tool)}
          description={
            <code className="font-mono text-mono-sm break-all text-tertiary">
              {modelNameOf(tool.name)}
            </code>
          }
          chips={<ToolBadges tool={tool} />}
          actions={
            <>
              <Button variant="ghost" icon={Undo2} onClick={() => setRemoving(true)}>
                {t("tool.remove")}
              </Button>
              {script === null ? null : (
                <Button variant="secondary" icon={PenLine} href={scriptHref(script.name)}>
                  {t("tool.editScript")}
                </Button>
              )}
            </>
          }
        />
      }
    >
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Standing tool={tool} />
          {changedUnder && dirty ? (
            <Banner
              tone="warning"
              actions={
                <Button size="sm" variant="secondary" onClick={follow}>
                  {t("tool.reload")}
                </Button>
              }
            >
              {t("tool.changed")}
            </Banner>
          ) : null}
          <Section title={t("tool.definition")}>
            <Card>
              <DefinitionForm
                draft={draft}
                onChange={setDraft}
                script={script}
                issues={issues}
                groups={groupsOf(state.tools)}
              />
            </Card>
            <FormActionBar
              dirty={dirty}
              pending={pending}
              onSave={() => void onSave()}
              onDiscard={follow}
              error={failure}
              saveLabel={t("tool.save")}
              issueCount={issues.length === 0 ? undefined : issues.length}
              disabledReason={issue === undefined ? undefined : text(issueText(issue))}
            />
          </Section>
          {script === null ? null : (
            <Section title={t("try.title")}>
              <Card>
                <TryPanel
                  key={`${script.name}-${script.digest}`}
                  script={script}
                  parameters={parameters}
                />
              </Card>
            </Section>
          )}
        </div>
        <aside className="flex min-w-0 flex-col gap-6">
          <ModelPreview
            name={draft.name}
            document={cleanDocument(draft.document)}
            parameters={parameters}
            script={script}
          />
          <UsedBy tool={tool} />
          <RecentCalls tool={tool} />
          <Section title={t("tool.script")}>
            <ScriptCard tool={tool} name={document.script} />
          </Section>
        </aside>
      </div>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        tone="danger"
        title={t("tool.removeTitle", { name: tool.name })}
        body={t("tool.removeBody", { script: document.script, count: users.length })}
        confirmLabel={t("tool.remove")}
        describeError={(cause) => (cause instanceof RemoveFailed ? cause.shown : String(cause))}
        onConfirm={async () => {
          const exit = await remove({ payload: { name: tool.name, base: tool.digest } })
          if (Exit.isFailure(exit)) throw new RemoveFailed(text(causeTextOf(exit.cause)))
          toast({ tone: "success", icon: Undo2, title: t("tool.removed", { name: tool.name }) })
          navigate(`/p/${PLUGIN_ID}`)
        }}
      />
    </Page>
  )
}

/** Why it could not be unpromoted, as the dialog says it. */
class RemoveFailed extends Error {
  readonly shown: string
  constructor(shown: string) {
    super(shown)
    this.shown = shown
  }
}

/** A page of the tool `name` that shows no tool: loading, not read, or not a tool that reads. */
const Bare = ({ name, children }: { readonly name: string; readonly children: ReactNode }) => {
  const t = useT(ToolsMessages)
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          breadcrumb={[{ label: t("tool.back"), href: listHref() }]}
          title={name}
          documentTitle={name}
        />
      }
    >
      {children}
    </Page>
  )
}

/** `/p/mcp-tools/t/:name`: one tool, and its loading, error, unreadable and not found states. */
export const ToolPage = ({ params }: PageProps) => {
  const t = useT(ToolsMessages)
  const name = params.name ?? ""
  const state = useAtomValue(toolsAtom)
  if (AsyncResult.isInitial(state)) {
    return (
      <Bare name={name}>
        <SkeletonText lines={8} />
      </Bare>
    )
  }
  if (!AsyncResult.isSuccess(state)) {
    return (
      <Bare name={name}>
        <Banner tone="danger" icon={TriangleAlert}>
          <span className="font-medium">{t("page.error")}</span>{" "}
          <TextView text={causeTextOf(state.cause)} />
        </Banner>
      </Bare>
    )
  }
  const tool = state.value.tools.find((one) => one.name === name)
  if (tool === undefined) {
    return (
      <PageNotFound
        title={t("tool.notFound")}
        description={name}
        icon={FileQuestion}
        breadcrumb={[{ label: t("tool.back"), href: listHref() }]}
        back={{ label: t("tool.back"), href: listHref() }}
      />
    )
  }
  if (tool.document === null) {
    return (
      <Bare name={name}>
        <Standing tool={tool} />
        <EmptyState
          icon={FileQuestion}
          size="section"
          title={t("list.unreadable")}
          description={<code className="font-mono text-mono-sm break-all">{tool.file}</code>}
        />
      </Bare>
    )
  }
  return <ToolView key={tool.name} tool={tool} document={tool.document} state={state.value} />
}
