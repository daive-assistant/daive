import { CORE_RULES_OWNER, pageField, type Rule, type RuleView } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  ErrorState,
  FormActionBar,
  Page,
  PageHeader,
  PageNotFound,
  SkeletonText,
  TwoStepButton,
  toast,
  useNow,
  useWizard,
} from "@daive/sdk/ui"
import {
  browserZone,
  catalogAtom,
  causeTextOf,
  eventKindsAtom,
  hrefOf,
  navigate,
  type PageProps,
  usePageContext,
  useQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FileQuestion, Trash2 } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { workspacesAtom } from "../../workspaces/index.ts"
import { BacktestSection, type SavedRule } from "../components/BacktestSection.tsx"
import { RuleForm } from "../components/RuleForm.tsx"
import { ruleHistoryRoute, ruleRoute } from "../components/RuleItem.tsx"
import { useAutomationWords } from "../components/useAutomationWords.ts"
import {
  automationsAtom,
  deleteRuleAtom,
  dryRunRuleAtom,
  saveRuleAtom,
} from "../data/automations.ts"
import { AutomationsWebMessages } from "../messages.ts"
import {
  type Editing,
  type EditorIssue,
  editingOf,
  editorIssues,
  isDirty,
  launchableOf,
  NEW_RULE_ID,
  newEditing,
  newRuleId,
  STEP_IDS,
  saveStartOf,
  sectionAnchor,
  specOf,
  stepOf,
  withEventNames,
} from "../model/editor.ts"
import { isMine, ruleNameOf } from "../model/rules.ts"

const LIST = "/automations"

const Loading = () => {
  const t = useT(AutomationsWebMessages)
  return (
    <Page
      header={
        <PageHeader
          title={t("editor.loading")}
          documentTitle={t("editor.loading")}
          size="detail"
          breadcrumb={[{ label: t("page.title"), href: hrefOf(LIST) }]}
        />
      }
    >
      <SkeletonText lines={6} />
    </Page>
  )
}

/** What the form is checked against and offers: the kinds of event, the actions, my workspaces. */
const useEditorData = () => {
  const kinds = useAtomValue(eventKindsAtom)
  const catalog = useAtomValue(catalogAtom)
  const workspaces = useAtomValue(workspacesAtom)
  const actionKinds = AsyncResult.isSuccess(catalog) ? catalog.value.actionKinds : null
  return {
    dryRuns:
      actionKinds === null
        ? null
        : (kind: string) => actionKinds.some((one) => one.kind === kind && one.dryRuns === true),
    kinds: AsyncResult.isSuccess(kinds) ? kinds.value : null,
    kindsFailed: AsyncResult.isFailure(kinds),
    launchables: AsyncResult.isSuccess(catalog) ? catalog.value.launchables : null,
    catalogFailed: AsyncResult.isFailure(catalog),
    workspaces: AsyncResult.isSuccess(workspaces) ? workspaces.value : null,
    workspacesFailed: AsyncResult.isFailure(workspaces),
  }
}

/** "Delete", asked twice, from the editor of a saved automation: back to the list once done. */
const DeleteRule = ({ rule }: { readonly rule: Rule }) => {
  const t = useT(AutomationsWebMessages)
  const remove = useAtomSet(deleteRuleAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const onConfirm = async () => {
    setPending(true)
    const exit = await remove({ payload: { id: rule.id } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      toast({ tone: "success", title: t("rule.deleted", { name: ruleNameOf(rule) }) })
      navigate(LIST, { replace: true })
    } else toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
  }
  return (
    <TwoStepButton
      label={t("rule.delete")}
      confirmLabel={t("rule.confirmDelete")}
      icon={Trash2}
      pending={pending}
      onConfirm={() => void onConfirm()}
    />
  )
}

/**
 * The editor of one automation of mine: its form, saved with the bar under it. A new one gets its
 * id from its name when it is first saved, and its page then becomes the one of that id.
 */
const Editor = ({
  rule,
  taken,
  on = null,
}: {
  /** The automation it changes, `null` for a new one. */
  readonly rule: RuleView | null
  /** The ids of my automations: a new one never takes one of them. */
  readonly taken: ReadonlyArray<string>
  /** The event a new one starts with, picked where I came from; `null`: none. */
  readonly on?: string | null
}) => {
  const t = useT(AutomationsWebMessages)
  const data = useEditorData()
  const words = useAutomationWords()
  const save = useAtomSet(saveRuleAtom, { mode: "promiseExit" })
  const dryRunAgain = useAtomSet(dryRunRuleAtom, { mode: "promiseExit" })
  const [initial, setInitial] = useState<Editing>(() =>
    rule === null ? newEditing() : editingOf(rule),
  )
  const [editing, setEditing] = useState<Editing>(() =>
    on === null ? initial : withEventNames(initial, [on]),
  )
  const [shown, setShown] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  // What I type here is not kept through a reload, so neither is the step.
  const wizard = useWizard(STEP_IDS, null)
  /** Shows the step of `issue`, the focus in its section. */
  const reveal = (issue: EditorIssue) =>
    wizard.reveal(stepOf(issue.section), `#${sectionAnchor(issue.section)}`)
  const dirty = isDirty(editing, initial)
  const now = useNow()
  const issues = editorIssues(editing, {
    kinds: data.kinds,
    launchables: data.launchables,
    workspaces: data.workspaces,
    clock: { zone: browserZone(), now },
  })
  const issuesShown = shown ? issues : []

  // Saved elsewhere (its switch on the list, another tab): followed while nothing is changed.
  // Only a new save of the rule moves the form: not each change of what I type.
  const savedAt = rule?.updatedAt ?? null
  useEffect(() => {
    if (rule === null || dirty) return
    const next = editingOf(rule)
    setInitial(next)
    setEditing(next)
  }, [savedAt])

  const submit = async () => {
    if (pending) return
    setShown(true)
    const first = issues[0]
    if (first !== undefined || editing.subject === null) {
      if (first !== undefined) reveal(first)
      return
    }
    const id = rule?.id ?? newRuleId(editing.name, taken)
    const spec = specOf(id, editing, editing.subject)
    // Alone, my yes holds for what the form shows: the action as the catalog has it now.
    const launchable = launchableOf(data.launchables ?? [], editing.subject)
    const start = saveStartOf(editing, spec, launchable, rule?.standing ?? null)
    if (start === undefined) {
      setShown(true)
      setFailure(t("editor.aloneUnknown"))
      return
    }
    setPending(true)
    setFailure(null)
    const exit = await save({
      payload: {
        rule: start.spec,
        ...(start.alone === undefined ? {} : { alone: start.alone }),
      },
    })
    // A live rule I turned to a dry run: it is one once saved.
    const again =
      Exit.isSuccess(exit) && start.dryRunAfter
        ? await dryRunAgain({ payload: { owner: CORE_RULES_OWNER, rule: exit.value.id } })
        : null
    setPending(false)
    if (Exit.isFailure(exit)) {
      setFailure(<TextView text={causeTextOf(exit.cause)} />)
      return
    }
    if (again !== null && Exit.isFailure(again)) {
      setFailure(<TextView text={causeTextOf(again.cause)} />)
      return
    }
    toast({ tone: "success", title: t("editor.saved", { name: ruleNameOf(exit.value) }) })
    if (rule === null) {
      navigate(ruleRoute(exit.value.id), { replace: true })
      return
    }
    const saved = editingOf(exit.value)
    const next: Editing = start.dryRunAfter ? { ...saved, start: "shadow" } : saved
    setInitial(next)
    setEditing(next)
    setShown(false)
  }

  // "Dry run on this" runs the rule as saved: once what I see is what is saved.
  const saved: SavedRule | null =
    rule === null
      ? null
      : {
          owner: rule.owner,
          id: rule.id,
          blocked: dirty
            ? t("backtest.saveFirst")
            : data.dryRuns !== null && !data.dryRuns(rule.subject.kind)
              ? t("backtest.noDryRun")
              : null,
        }

  const name = editing.name.trim()
  const title =
    rule === null
      ? name === ""
        ? t("editor.newTitle")
        : name
      : name === ""
        ? ruleNameOf(rule)
        : name
  return (
    <Page
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          size="detail"
          breadcrumb={[{ label: t("page.title"), href: hrefOf(LIST) }]}
          description={rule === null ? t("editor.newDescription") : t("editor.editDescription")}
          actions={rule === null ? null : <DeleteRule rule={rule} />}
        />
      }
    >
      <RuleForm
        editing={editing}
        setEditing={setEditing}
        kinds={data.kinds}
        kindsFailed={data.kindsFailed}
        launchables={data.launchables}
        catalogFailed={data.catalogFailed}
        kindLabel={words.kind}
        workspaces={data.workspaces}
        workspacesFailed={data.workspacesFailed}
        dryRuns={data.dryRuns}
        backtest={<BacktestSection editing={editing} saved={saved} words={words} />}
        issues={issuesShown}
        wizard={wizard}
        intent={rule === null ? "create" : "edit"}
        footer={({ previous, next, acts }) => (
          <FormActionBar
            previous={previous}
            next={next}
            showSave={acts}
            width="full"
            persistent
            saveWhenClean={rule === null}
            dirty={dirty}
            pending={pending}
            onSave={() => void submit()}
            onDiscard={() => {
              setEditing(initial)
              setShown(false)
              setFailure(null)
            }}
            saveLabel={rule === null ? t("editor.create") : t("editor.save")}
            idleHint={rule === null ? t("editor.idle") : undefined}
            issueCount={issuesShown.length === 0 ? undefined : issuesShown.length}
            onShowIssues={() => {
              const first = issuesShown[0]
              if (first !== undefined) reveal(first)
            }}
            error={failure ?? undefined}
            closeHref={hrefOf(rule === null ? LIST : ruleHistoryRoute(`${rule.owner}/${rule.id}`))}
            closeLabel={rule === null ? t("editor.close") : t("editor.seeHistory")}
          />
        )}
      />
    </Page>
  )
}

/**
 * `#/automations/new` (`?on=<event>`) and `#/automations/:id`: the editor of an automation of mine, once the rules
 * are read (a new one needs their ids). A rule a plugin saved is edited in that plugin, never here.
 */
const RuleEditorPage = ({ params }: PageProps) => {
  const t = useT(AutomationsWebMessages)
  const id = params.id ?? NEW_RULE_ID
  const on = useQuery().get("on")
  const automations = useAtomValue(automationsAtom)
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("automation"),
      rule: pageField.technical(id === NEW_RULE_ID ? null : id),
    },
  })
  if (AsyncResult.isFailure(automations)) {
    return (
      <Page
        header={
          <PageHeader
            title={t("editor.readFailed")}
            documentTitle={t("editor.readFailed")}
            size="detail"
            breadcrumb={[{ label: t("page.title"), href: hrefOf(LIST) }]}
          />
        }
      >
        <ErrorState title={t("editor.readFailed")} message={t("editor.readFailedHelp")} />
      </Page>
    )
  }
  if (!AsyncResult.isSuccess(automations)) return <Loading />
  const mine = automations.value.rules.filter(isMine)
  if (id === NEW_RULE_ID) {
    return <Editor key={NEW_RULE_ID} rule={null} taken={mine.map((one) => one.id)} on={on} />
  }
  const rule = mine.find((one) => one.id === id && one.owner === CORE_RULES_OWNER)
  if (rule === undefined) {
    return (
      <PageNotFound
        title={t("editor.notFound")}
        description={t("editor.notFoundHelp")}
        icon={FileQuestion}
        breadcrumb={[{ label: t("page.title"), href: hrefOf(LIST) }]}
        back={{ label: t("editor.back"), href: hrefOf(LIST) }}
      />
    )
  }
  return <Editor key={rule.id} rule={rule} taken={mine.map((one) => one.id)} />
}

export default RuleEditorPage
