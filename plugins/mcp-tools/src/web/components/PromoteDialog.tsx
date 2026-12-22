import { issueText } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Badge,
  Banner,
  Button,
  Dialog,
  EmptyState,
  KindIcon,
  SearchField,
  Skeleton,
  toast,
} from "@daive/sdk/ui"
import { causeTextOf, navigate } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import {
  ArrowLeft,
  ArrowUpFromLine,
  FileCode2,
  Lock,
  PenLine,
  Send,
  TriangleAlert,
  Wrench,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { ToolsMessages } from "../../messages.ts"
import { parametersOf } from "../../shared/modelView.ts"
import type { ScriptChoice, ToolsState } from "../../shared/rpcs.ts"
import { saveToolAtom, toolsValueAtom } from "../data/atoms.ts"
import {
  cleanDocument,
  type Draft,
  draftIssues,
  draftOfScript,
  groupsOf,
  pickable,
} from "../model/tools.ts"
import { toolRoute, writeScriptHref } from "../routes.ts"
import { DefinitionForm } from "./DefinitionForm.tsx"
import { ModelPreview } from "./ModelPreview.tsx"
import { ScriptTile } from "./ScriptTile.tsx"

const EFFECT_ICONS = { read: Lock, local: PenLine, external: Send } as const

/** One script of the list: its label and name, what it says, its inputs, why it cannot be. */
const ScriptRow = ({
  choice,
  onPick,
}: {
  readonly choice: ScriptChoice
  readonly onPick: (choice: ScriptChoice) => void
}) => {
  const t = useT(ToolsMessages)
  const text = useText()
  const { script, blockers, promotedAs } = choice
  const Effects = EFFECT_ICONS[script.effects]
  return (
    <li>
      <button
        type="button"
        disabled={blockers.length > 0}
        onClick={() => onPick(choice)}
        data-script={script.name}
        className="group flex w-full min-w-0 items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors enabled:hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-70"
      >
        <ScriptTile script={script.name} size={28} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="min-w-0 truncate font-medium text-primary">
              <TextView text={script.label} />
            </span>
            <span className="font-mono text-mono-sm text-tertiary">{script.name}</span>
            {promotedAs.length === 0 ? null : (
              <Badge tone="working" icon={Wrench}>
                {t("promote.already", { names: promotedAs.join(", ") })}
              </Badge>
            )}
          </span>
          <span className="line-clamp-1 text-small text-secondary">{script.description}</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption text-tertiary">
            <span>{t("list.parameters", { count: parametersOf(script).length })}</span>
            <span className="inline-flex items-center gap-1">
              <Effects aria-hidden className="size-3" />
              {t(`effects.${script.effects}`)}
            </span>
            {script.outputs.length === 0 ? <span>{t("promote.noOutput")}</span> : null}
          </span>
          {blockers.length === 0 ? null : (
            <span className="mt-0.5 inline-flex items-start gap-1 text-caption text-waiting">
              <TriangleAlert aria-hidden className="mt-0.5 size-3 shrink-0" />
              {blockers.map((issue) => text(issueText(issue))).join(" ")}
            </span>
          )}
        </span>
        {blockers.length > 0 ? null : (
          <ArrowUpFromLine
            aria-hidden
            className="mt-1 size-4 shrink-0 text-tertiary opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          />
        )}
      </button>
    </li>
  )
}

/** The dialog once my tools and scripts are read. */
const Promote = ({
  state,
  initial,
  onClose,
}: {
  readonly state: ToolsState
  readonly initial: string | null
  readonly onClose: () => void
}) => {
  const t = useT(ToolsMessages)
  const save = useAtomSet(saveToolAtom, { mode: "promiseExit" })
  const taken = new Set(state.tools.map((one) => one.name))
  const [query, setQuery] = useState("")
  const [draft, setDraft] = useState<Draft | null>(() => {
    const found = state.scripts.find((one) => one.script.name === initial)
    return found === undefined || found.blockers.length > 0
      ? null
      : draftOfScript(found.script, taken)
  })
  const [first, setFirst] = useState(draft)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)

  const script =
    draft === null
      ? null
      : (state.scripts.find((one) => one.script.name === draft.document.script)?.script ?? null)
  const issues =
    draft === null
      ? []
      : draftIssues(draft, script, taken, (name) => ToolsMessages.text("refused.exists", { name }))
  const [issue] = issues

  const submit = async () => {
    if (draft === null || pending) return
    setPending(true)
    setFailure(null)
    const exit = await save({
      payload: {
        previous: null,
        name: draft.name,
        document: cleanDocument(draft.document),
        base: null,
      },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setFailure(<TextView text={causeTextOf(exit.cause)} />)
      return
    }
    onClose()
    toast({ tone: "success", icon: Wrench, title: t("promote.done", { name: exit.value.name }) })
    navigate(toolRoute(exit.value.name))
  }

  if (draft === null) {
    const shown = pickable(state.scripts, query)
    return (
      <Dialog
        open
        onOpenChange={(open) => (open ? undefined : onClose())}
        size="lg"
        tile={
          <KindIcon icon={ArrowUpFromLine} tint="violet" size={32} label={t("promote.title")} />
        }
        title={t("promote.title")}
        description={t("promote.pickHelp")}
        footer={
          <Button variant="ghost" onClick={onClose}>
            {t("promote.cancel")}
          </Button>
        }
      >
        {state.scripts.length === 0 ? (
          <EmptyState
            icon={FileCode2}
            title={t("promote.noScripts")}
            description={t("promote.noScriptsHelp")}
            primary={
              <Button variant="secondary" icon={PenLine} href={writeScriptHref()}>
                {t("page.write")}
              </Button>
            }
          />
        ) : (
          <div className="flex flex-col gap-3">
            <SearchField
              value={query}
              onChange={setQuery}
              placeholder={t("promote.search")}
              count={query.trim() === "" ? undefined : shown.length}
            />
            {shown.length === 0 ? (
              <p className="py-6 text-center text-small text-secondary">{t("promote.noMatch")}</p>
            ) : (
              <ul className="-mx-2 flex flex-col" aria-label={t("promote.title")}>
                {shown.map((choice) => (
                  <ScriptRow
                    key={choice.script.name}
                    choice={choice}
                    onPick={(picked) => {
                      const next = draftOfScript(picked.script, taken)
                      setDraft(next)
                      setFirst(next)
                      setFailure(null)
                    }}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </Dialog>
    )
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      size="xl"
      tile={<KindIcon icon={ArrowUpFromLine} tint="violet" size={32} label={t("promote.title")} />}
      title={t("promote.defineTitle", { script: draft.document.script })}
      description={t("promote.defineHelp")}
      dirty={draft !== first}
      footer={
        <>
          {initial === null ? (
            <Button variant="ghost" icon={ArrowLeft} onClick={() => setDraft(null)}>
              {t("promote.back")}
            </Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              {t("promote.cancel")}
            </Button>
          )}
          <Button
            variant="primary"
            icon={ArrowUpFromLine}
            pending={pending}
            disabledReason={issue === undefined ? undefined : <TextView text={issueText(issue)} />}
            onClick={() => void submit()}
          >
            {t("promote.submit")}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
        <div className="flex min-w-0 flex-col gap-4">
          {failure === null ? null : (
            <Banner tone="danger" onDismiss={() => setFailure(null)}>
              {failure}
            </Banner>
          )}
          <DefinitionForm
            draft={draft}
            onChange={setDraft}
            script={script}
            issues={issues}
            groups={groupsOf(state.tools)}
            narrow
          />
        </div>
        <div className="min-w-0">
          <ModelPreview
            className="lg:sticky lg:top-0"
            name={draft.name}
            document={cleanDocument(draft.document)}
            parameters={script === null ? [] : parametersOf(script, draft.document.parameters)}
            script={script}
          />
        </div>
      </div>
    </Dialog>
  )
}

/**
 * « Promote a script »: a script of mine first, then its definition for Claude beside « What
 * Claude sees », live. Opened on a script, it starts at its definition. Mounted while it is open.
 */
export const PromoteDialog = ({
  script,
  onClose,
}: {
  readonly script: string | null
  readonly onClose: () => void
}) => {
  const t = useT(ToolsMessages)
  const state = useAtomValue(toolsValueAtom)
  if (state !== null) return <Promote state={state} initial={script} onClose={onClose} />
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      size="lg"
      title={t("promote.title")}
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </Dialog>
  )
}
