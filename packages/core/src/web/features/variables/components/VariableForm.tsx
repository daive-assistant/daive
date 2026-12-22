import {
  type Issue,
  issueOf,
  issueText,
  Refused,
  type Text,
  type VariableEntry,
  VariablesMessages,
  variableIssues,
  variableRoute,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Field,
  FormActionBar,
  FormSection,
  type FormSectionStatus,
  Input,
  IssueList,
  Page,
  PageHeader,
  toast,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  DraftConflictBanner,
  hrefOf,
  navigate,
  TypeEditor,
  useShortcut,
} from "@daive/sdk/web"
import { useAtom, useAtomSet } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { CircleCheck, Shapes, Tag, TextCursorInput } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import {
  type EditorState,
  editorStateAtom,
  savedVariableAtom,
  saveVariableAtom,
} from "../data/variables.ts"
import { VariablesWebMessages } from "../messages.ts"
import {
  type Draft,
  isDirty,
  isUnread,
  readsOtherwise,
  setDescription,
  setName,
  setType,
  typedName,
} from "../model/draft.ts"
import { LIST, toApprove } from "../model/list.ts"
import { ApproveBanner } from "./ApproveBanner.tsx"
import { ValueEditor } from "./ValueEditor.tsx"
import { HowToUse, UsedBy, useUsers, VariableIcon } from "./VariableBits.tsx"
import { useVariableBreadcrumb } from "./VariableStates.tsx"

const FIELDS = ["name", "type", "value"] as const
type FieldName = (typeof FIELDS)[number]
/** The control of a field, which a problem leads to. */
const CONTROLS: Readonly<Record<FieldName, string>> = {
  name: "variable-name",
  type: "variable-type",
  value: "variable-value",
}

const fieldOf = (issue: Issue): FieldName =>
  FIELDS.find((one) => issue.at === one || issue.at?.startsWith(`${one}.`)) ?? "value"

const lines = (issues: ReadonlyArray<Issue>): ReadonlyArray<ReactNode> =>
  issues.map((issue, index) => <TextView key={index} text={issueText(issue)} />)

export interface VariableFormProps {
  /** Where the editor starts when I changed nothing: the file, or a new variable. */
  readonly initial: Draft
  /** The file as it is on disk now; `null` for a new one. */
  readonly entry: VariableEntry | null
  /** The names the other variables have. */
  readonly taken: ReadonlyArray<string>
  /** The buttons of the header. */
  readonly actions?: ReactNode
}

/** The editor of one variable: its name, its type, its value, with what uses it beside. */
export const VariableForm = ({ initial, entry, taken, actions }: VariableFormProps) => {
  const t = useT(VariablesWebMessages)
  const show = useText()
  const breadcrumb = useVariableBreadcrumb()
  const save = useAtomSet(saveVariableAtom, { mode: "promiseExit" })
  const setSaved = useAtomSet(savedVariableAtom)
  const [stored, setStored] = useAtom(editorStateAtom(`variable:${initial.previous ?? ""}`))
  // What I changed is kept while I am elsewhere; with nothing of mine, the file is followed.
  const kept =
    stored !== null &&
    (isDirty(stored.draft) || (stored.before !== null && stored.before === entry?.digest))
  const state: EditorState = kept
    ? stored
    : { draft: initial, touched: [], showAll: false, before: null }
  const { draft } = state
  const { document } = draft
  const isNew = draft.previous === null
  const dirty = isDirty(draft)
  const unread = isUnread(draft)
  const [serverIssues, setServerIssues] = useState<ReadonlyArray<Issue>>([])
  const [failure, setFailure] = useState<Text | null>(null)
  const [pending, setPending] = useState(false)
  // The file changed under what I did not save: a `git pull`, or another tab.
  const stale = dirty && entry !== null && entry.digest !== draft.base
  const users = useUsers(draft.previous ?? "")

  const other = taken.find((one) => one.toLowerCase() === document.name.toLowerCase())
  const own = [
    ...variableIssues(document),
    ...(other === undefined
      ? []
      : [issueOf(VariablesMessages.text("issue.nameTaken", { name: other }), "name")]),
    ...(unread ? [issueOf(VariablesWebMessages.text("editor.unread"), "value")] : []),
  ]
  // A new variable says what is missing once I passed there, never as it opens.
  const shown = [
    ...own.filter((issue) => !isNew || state.showAll || state.touched.includes(fieldOf(issue))),
    ...serverIssues.filter((one) => !own.some((mine) => mine.at === one.at)),
  ]
  const at = (field: FieldName) => shown.filter((issue) => fieldOf(issue) === field)
  const reveal = (issues: ReadonlyArray<Issue>) => {
    const field = FIELDS.find((one) => issues.some((issue) => fieldOf(issue) === one))
    if (field === undefined) return
    const control = globalThis.document.getElementById(CONTROLS[field])
    control?.scrollIntoView({ block: "center" })
    control?.focus({ preventScroll: true })
  }

  // Closing the tab loses what is not written: the browser asks. Another page of Daive keeps it.
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  const change = (next: Draft, field: FieldName | null) => {
    setStored({
      ...state,
      draft: next,
      touched:
        field === null || state.touched.includes(field) ? state.touched : [...state.touched, field],
    })
    setServerIssues([])
    setFailure(null)
  }
  const discard = () => {
    setStored(null)
    setServerIssues([])
    setFailure(null)
  }

  const submit = async () => {
    if (pending || (!dirty && !isNew)) return
    if (own.length > 0) {
      setStored({ ...state, showAll: true })
      reveal(own)
      return
    }
    setPending(true)
    const exit = await save({ payload: { document, previous: draft.previous, base: draft.base } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      const { name, digest } = exit.value
      const next = !isNew && readsOtherwise(draft) && users !== null && users.length > 0
      toast({
        tone: "success",
        icon: CircleCheck,
        title: t(next ? "editor.savedNext" : "editor.saved"),
      })
      setSaved(name)
      if (name === draft.previous) {
        // What was saved shows until the file is read again.
        setStored({
          ...state,
          draft: { ...draft, saved: document, base: digest, text: null },
          before: entry?.digest ?? null,
        })
        return
      }
      setStored(null)
      navigate(variableRoute(name), { replace: true })
      return
    }
    const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
    if (error instanceof Refused && error.issues !== undefined && error.issues.length > 0) {
      setServerIssues(error.issues)
      setStored({ ...state, showAll: true })
      reveal(error.issues)
    }
    setFailure(causeTextOf(exit.cause))
  }
  const submitRef = useRef(submit)
  submitRef.current = submit
  useShortcut(
    {
      id: "core.variables.save",
      keys: ["mod+s"],
      scope: "editor",
      group: VariablesWebMessages.text("title"),
      label: VariablesWebMessages.text("editor.save"),
      run: () => void submitRef.current(),
    },
    [],
  )

  const statusOf = (field: FieldName): FormSectionStatus => {
    const count = at(field).length
    if (count > 0) return { issues: count }
    return own.some((issue) => fieldOf(issue) === field) ? "pending" : "done"
  }
  const title = draft.previous ?? t("editor.newTitle")
  const renamed =
    !isNew && document.name !== draft.previous && users !== null && users.length > 0
      ? t("editor.renamed", { names: users.map((one) => show(one.label)).join(", ") })
      : undefined
  const nameIssues = at("name")

  return (
    <Page
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          size="detail"
          sticky={false}
          breadcrumb={breadcrumb}
          leading={<VariableIcon document={document} size={36} />}
          actions={actions}
          description={
            isNew ? undefined : (
              <span title={entry?.file}>
                {t("editor.fileIs")}{" "}
                <span className="font-mono text-mono-sm">{`variables/${draft.previous}.json`}</span>
              </span>
            )
          }
        />
      }
    >
      {entry !== null && toApprove(entry) && state.before === null ? (
        <ApproveBanner entry={entry} />
      ) : null}
      {stale ? (
        <DraftConflictBanner
          onTakeTheirs={discard}
          onKeepMine={() =>
            // Mine over it: the next save starts from what is there now.
            setStored({ ...state, draft: { ...draft, base: entry?.digest ?? null } })
          }
        />
      ) : null}
      <div className="grid min-w-0 items-start gap-6 @[900px]:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
        <div className="flex min-w-0 flex-col gap-5">
          <FormSection
            id="variable-identity"
            variant="step"
            icon={Tag}
            step={1}
            title={t("editor.identity")}
            description={t("editor.identityHelp")}
            status={statusOf("name")}
          >
            <div className="flex flex-col gap-5">
              <Field
                id={CONTROLS.name}
                label={t("editor.name")}
                help={t("editor.nameHelp")}
                error={
                  nameIssues.length === 0 ? undefined : (
                    <span className="flex flex-col gap-0.5">{lines(nameIssues)}</span>
                  )
                }
                warning={renamed}
              >
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid}
                    className="font-mono"
                    autoComplete="off"
                    spellCheck={false}
                    autoFocus={isNew && document.name === ""}
                    value={document.name}
                    placeholder="backendDevs"
                    onChange={(event) =>
                      change(setName(draft, typedName(event.target.value)), null)
                    }
                    onBlur={() => change(draft, "name")}
                  />
                )}
              </Field>
              <Field label={t("editor.description")}>
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    value={document.description}
                    placeholder={t("editor.descriptionPlaceholder")}
                    onChange={(event) => change(setDescription(draft, event.target.value), null)}
                  />
                )}
              </Field>
            </div>
          </FormSection>
          <FormSection
            id="variable-shape"
            variant="step"
            icon={Shapes}
            step={2}
            title={t("editor.type")}
            description={t("editor.typeHelp")}
            status={statusOf("type")}
          >
            <div
              id={CONTROLS.type}
              tabIndex={-1}
              className="flex min-w-0 flex-col gap-3 outline-hidden"
            >
              <TypeEditor
                label={t("editor.typeLabel")}
                name={document.name || t("editor.newTitle")}
                type={document.type}
                onChange={(type) => change(setType(draft, type), "type")}
              />
              <IssueList issues={lines(at("type"))} />
            </div>
          </FormSection>
          <FormSection
            id="variable-content"
            variant="step"
            icon={TextCursorInput}
            step={3}
            title={t("editor.value")}
            description={t("editor.valueHelp")}
            status={statusOf("value")}
          >
            <div
              id={CONTROLS.value}
              tabIndex={-1}
              className="flex min-w-0 scroll-mb-28 flex-col gap-3 outline-hidden"
            >
              <ValueEditor draft={draft} onChange={(next) => change(next, "value")} />
              {/* A problem inside the value is told under its field. */}
              <IssueList
                issues={lines(at("value").filter((one) => one.at === "value" && !unread))}
              />
            </div>
          </FormSection>
          <FormActionBar
            persistent
            width="full"
            dirty={dirty}
            pending={pending}
            error={failure === null ? undefined : <TextView text={failure} />}
            saveWhenClean={isNew}
            saveLabel={isNew ? t("editor.create") : t("editor.save")}
            idleHint={isNew ? t("editor.idleHint") : undefined}
            issueCount={shown.length}
            onShowIssues={() => reveal(shown)}
            closeHref={hrefOf(LIST)}
            onSave={() => void submit()}
            onDiscard={discard}
          />
        </div>
        <aside className="flex min-w-0 flex-col gap-5 @[900px]:sticky @[900px]:top-0">
          <HowToUse name={document.name} />
          {isNew ? null : <UsedBy users={users} />}
        </aside>
      </div>
    </Page>
  )
}
