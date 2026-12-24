import {
  guessedLabelOf,
  type Issue,
  isRecordType,
  issueOf,
  issueText,
  keyFieldsOf,
  labelFieldsOf,
  mySchemaName,
  type RecordType,
  Refused,
  type SchemaDocument,
  type SchemaEntry,
  SchemasMessages,
  schemaIssues,
  stillFits,
  type Text,
  typeChanges,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Field,
  FormActionBar,
  FormSection,
  type FormSectionStatus,
  Input,
  IssueList,
  PageHeader,
  Select,
  toast,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  DockedPage,
  DraftConflictBanner,
  DraftStatus,
  hrefOf,
  navigate,
  SchemaEditor,
  useAutosave,
  useDropUnread,
  useShortcut,
  useUnreadProblem,
} from "@daive/sdk/web"
import { useAtom, useAtomSet } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { CircleCheck, KeyRound, RotateCcw, Shapes, Tag, TriangleAlert } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import {
  createSchemaDraftAtom,
  type EditorState,
  editorStateAtom,
  promoteSchemaDraftAtom,
  savedSchemaAtom,
  saveSchemaAtom,
  writeSchemaDraftAtom,
} from "../data/schemas.ts"
import { SchemasWebMessages } from "../messages.ts"
import { LIST, mineRoute } from "../model/addresses.ts"
import {
  type Draft,
  isDirty,
  saidBy,
  setDescription,
  setKeyField,
  setLabel,
  setLabelField,
  setName,
  setSchema,
} from "../model/draft.ts"
import { holdersOf } from "../model/list.ts"
import { SchemaColumns, SchemaIcon, TryValue, UsedBy, useUses } from "./SchemaBits.tsx"
import { useSchemaBreadcrumb } from "./SchemaStates.tsx"
import { useSchemaDock } from "./useSchemaDock.ts"

const NAME = "schema-name"
const LABEL = "schema-label"
const SHAPE = "schema-shape"
const KEY_FIELD = "schema-key-field"
const LABEL_FIELD = "schema-label-field"
const FIELDS = ["label", "name", "schema", "keyField", "labelField"] as const
type FieldName = (typeof FIELDS)[number]
/** The control of a field, which a problem leads to. */
const CONTROLS: Readonly<Record<FieldName, string>> = {
  label: LABEL,
  name: NAME,
  schema: SHAPE,
  keyField: KEY_FIELD,
  labelField: LABEL_FIELD,
}

const fieldOf = (issue: Issue): FieldName =>
  FIELDS.find((one) => issue.at === one || issue.at?.startsWith(`${one}.`)) ?? "schema"

const lines = (issues: ReadonlyArray<Issue>): ReadonlyArray<ReactNode> =>
  issues.map((issue, index) => <TextView key={index} text={issueText(issue)} />)

/** Several problems of one control, as its field says them. */
const errorOf = (issues: ReadonlyArray<Issue>): ReactNode =>
  issues.length === 0 ? undefined : (
    <span className="flex flex-col gap-0.5">
      {lines(issues).map((line, index) => (
        <span key={index}>{line}</span>
      ))}
    </span>
  )

/** What stands for « none of its fields » in a select, which shows nothing for an empty text. */
const AUTOMATIC = "(automatic)"

/** Its key and its label: what a relation to it keeps, and what I read when I pick one. */
const IdentityFields = ({
  type,
  document,
  errorOfKey,
  errorOfLabel,
  onKey,
  onLabel,
}: {
  readonly type: RecordType
  readonly document: SchemaDocument
  readonly errorOfKey: ReactNode
  readonly errorOfLabel: ReactNode
  readonly onKey: (field: string | null) => void
  readonly onLabel: (field: string | null) => void
}) => {
  const t = useT(SchemasWebMessages)
  const calledOf = (field: string) => type.about?.[field]?.label ?? field
  const guessed = guessedLabelOf(type)
  /** `fields`, and the one that is set, even when it no longer can be. */
  const optionsOf = (fields: ReadonlyArray<string>, now: string | undefined, automatic: string) => [
    { value: AUTOMATIC, label: automatic },
    ...[...new Set([...fields, ...(now === undefined ? [] : [now])])].map((field) => ({
      value: field,
      label: calledOf(field),
    })),
  ]
  const given = (next: string) => (next === AUTOMATIC ? null : next)
  return (
    <div className="grid gap-5 @[720px]:grid-cols-2">
      <Field
        id={KEY_FIELD}
        label={t("editor.keyField")}
        help={t("editor.keyFieldHelp")}
        error={errorOfKey}
      >
        {(ids) => (
          <Select
            id={ids.id}
            aria-describedby={ids.describedBy}
            className="w-full"
            value={document.keyField ?? AUTOMATIC}
            onChange={(next) => onKey(given(next))}
            options={optionsOf(keyFieldsOf(type), document.keyField, t("editor.keyAutomatic"))}
          />
        )}
      </Field>
      <Field
        id={LABEL_FIELD}
        label={t("editor.labelField")}
        help={t("editor.labelFieldHelp")}
        error={errorOfLabel}
      >
        {(ids) => (
          <Select
            id={ids.id}
            aria-describedby={ids.describedBy}
            className="w-full"
            value={document.labelField ?? AUTOMATIC}
            onChange={(next) => onLabel(given(next))}
            options={optionsOf(
              labelFieldsOf(type),
              document.labelField,
              guessed === null
                ? t("editor.labelNone")
                : t("editor.labelAutomatic", { field: calledOf(guessed) }),
            )}
          />
        )}
      </Field>
    </div>
  )
}

export interface SchemaFormProps {
  /** Where the editor starts when I changed nothing: the file, or what a new one starts from. */
  readonly initial: Draft
  /** The file as it is on disk now; `null` for a draft not made yet. */
  readonly entry: SchemaEntry | null
  /** The names my other schemas have. */
  readonly taken: ReadonlySet<string>
  /** Claude's side shows at once. */
  readonly claude: boolean
  /** The buttons of the header (a schema of mine: duplicate, delete). */
  readonly actions?: ReactNode
  /**
   * A new schema: what I type is written in its draft as I go, since Claude reads it there, and
   * « Create » saves it once among my schemas. Its first write makes it, under its `id`.
   */
  readonly file?:
    | {
        readonly id: string
        readonly made: boolean
        readonly origin: string | null
        readonly onWritten: (entry: SchemaEntry) => void
        readonly onMade: () => void
      }
    | undefined
}

/**
 * The editor of one schema: its label, its name, its shape as fields or as JSON, with a value to
 * try and what uses it beside, and Claude docked on the right.
 */
export const SchemaForm = ({ initial, entry, taken, claude, actions, file }: SchemaFormProps) => {
  const t = useT(SchemasWebMessages)
  const breadcrumb = useSchemaBreadcrumb()
  const save = useAtomSet(saveSchemaAtom, { mode: "promiseExit" })
  const promote = useAtomSet(promoteSchemaDraftAtom, { mode: "promiseExit" })
  const createDraft = useAtomSet(createSchemaDraftAtom, { mode: "promiseExit" })
  const writeDraft = useAtomSet(writeSchemaDraftAtom, { mode: "promiseExit" })
  const setSaved = useAtomSet(savedSchemaAtom)
  const place = file === undefined ? `schema:${initial.previous}` : `schema-draft:${file.id}`
  const [stored, setStored] = useAtom(editorStateAtom(place))
  // What I changed is kept while I am elsewhere; with nothing of mine, the file is followed.
  const kept =
    stored !== null &&
    (isDirty(stored.draft) || (stored.before !== null && stored.before === entry?.digest))
  const state: EditorState = kept
    ? stored
    : {
        draft: initial,
        touched: stored?.touched ?? [],
        showAll: stored?.showAll ?? false,
        before: null,
      }
  const { draft } = state
  const { document } = draft
  const isNew = draft.previous === null
  const dirty = isDirty(draft)
  const [serverIssues, setServerIssues] = useState<ReadonlyArray<Issue>>([])
  const [failure, setFailure] = useState<Text | null>(null)
  const [pending, setPending] = useState(false)
  // The file changed under what I did not save: Claude wrote in it, or another tab did.
  const stale = dirty && entry !== null && entry.digest !== draft.base

  const byHand = `${place}:schema`
  const unread = useUnreadProblem([byHand])
  const dropUnread = useDropUnread()
  const own = [
    ...schemaIssues(document),
    ...(taken.has(document.name)
      ? [issueOf(SchemasMessages.text("issue.nameTaken", { name: document.name }), "name")]
      : []),
  ]
  const blocking = [...own, ...(unread === null ? [] : [issueOf(unread, "schema")])]
  // A new schema says what is missing once I passed there, never as it opens.
  const shown = [
    ...own.filter((issue) => !isNew || state.showAll || state.touched.includes(fieldOf(issue))),
    ...(unread !== null && state.showAll ? [issueOf(unread, "schema")] : []),
    ...serverIssues.filter((one) => !own.some((mine) => mine.at === one.at)),
  ]
  const at = (field: FieldName) => shown.filter((issue) => fieldOf(issue) === field)
  const reveal = (issues: ReadonlyArray<Issue>) => {
    const field = FIELDS.find((one) => issues.some((issue) => fieldOf(issue) === one))
    if (field === undefined) return
    const control = globalThis.document.getElementById(CONTROLS[field])
    // What is wrong with the shape is told under it, however long it is.
    control?.scrollIntoView({ block: field === "schema" ? "end" : "center" })
    control?.focus({ preventScroll: true })
  }

  const unmade = file !== undefined && !file.made
  const [makeFailure, setMakeFailure] = useState<Text | null>(null)
  const makeFailureRef = useRef<Text | null>(null)
  const autosave = useAutosave({
    key: saidBy(document),
    dirty: file !== undefined && dirty && !stale && !pending,
    // The first change makes the draft at once: Claude has a file to write in.
    ...(unmade ? { delay: 0 } : {}),
    save: async () => {
      if (file === undefined || (file.made && !dirty)) return true
      const { id, made, origin } = file
      const write = async (base: string | null): Promise<SchemaEntry | null> => {
        const exit = await writeDraft({ payload: { id, document, base } })
        return Exit.isSuccess(exit) ? exit.value : null
      }
      const create = async (): Promise<SchemaEntry | null> => {
        const exit = await createDraft({ payload: { id, document, origin } })
        makeFailureRef.current = Exit.isFailure(exit) ? causeTextOf(exit.cause) : null
        setMakeFailure(makeFailureRef.current)
        return Exit.isSuccess(exit) ? exit.value.entry : null
      }
      let now = made ? await write(draft.base) : await create()
      // Made already by an answer that never came back: what I typed since is written over it.
      if (
        !made &&
        now !== null &&
        (now.document === null || saidBy(now.document) !== saidBy(document))
      ) {
        now = await write(now.digest)
      }
      if (now === null) return false
      const { digest } = now
      file.onWritten(now)
      setStored((current) =>
        current === null
          ? null
          : { ...current, draft: { ...current.draft, saved: document, base: digest } },
      )
      if (!made) file.onMade()
      return true
    },
  })
  const { flush } = autosave
  /** The draft on disk before something is done with it: `null`, or why it is not. */
  const ensureMade = useCallback(
    async (): Promise<Text | null> =>
      (await flush())
        ? null
        : (makeFailureRef.current ?? SchemasWebMessages.text("editor.createFailed")),
    [flush],
  )
  const dock = useSchemaDock(
    file === undefined
      ? { _tag: "Schema", name: initial.previous ?? document.name }
      : { _tag: "Draft", id: file.id },
    claude,
    unmade ? ensureMade : undefined,
  )

  // Closing the tab loses what is not written: the browser asks. Another page of Daive keeps it.
  const unwritten = dirty && (file === undefined || unmade)
  useEffect(() => {
    if (!unwritten) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unwritten])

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
    dropUnread(place)
    setStored(null)
    setServerIssues([])
    setFailure(null)
  }

  const uses = useUses(mySchemaName(draft.previous ?? ""))
  const holders = holdersOf(uses)

  const submit = async () => {
    if (pending || (!dirty && !isNew && unread === null)) return
    if (blocking.length > 0) {
      setStored({ ...state, showAll: true })
      reveal(blocking)
      return
    }
    setPending(true)
    const refusal = unmade ? await ensureMade() : null
    if (refusal !== null) {
      setPending(false)
      setFailure(refusal)
      return
    }
    const exit =
      file === undefined
        ? await save({ payload: { document, previous: draft.previous, base: draft.base } })
        : await promote({ payload: { id: file.id, document } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      const { name, digest } = exit.value
      const changes = file === undefined ? typeChanges(draft.saved.schema, document.schema) : []
      const unfit = uses.some((one) => one.side !== "field" && !stillFits(one.side, changes))
      toast({
        tone: "success",
        icon: CircleCheck,
        title: t(unfit ? "editor.savedUnfit" : "editor.saved"),
      })
      setSaved(name)
      if (file === undefined && name === draft.previous) {
        // What was saved shows until the file is read again.
        setStored({
          ...state,
          draft: { ...draft, saved: document, base: digest },
          before: entry?.digest ?? null,
        })
        return
      }
      setStored(null)
      // Its own page, with its conversation beside it.
      navigate(mineRoute(name), { replace: true })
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
      id: "core.schemas.save",
      keys: ["mod+s"],
      scope: "editor",
      group: SchemasWebMessages.text("title"),
      label: SchemasWebMessages.text("editor.save"),
      run: () => void submitRef.current(),
    },
    [],
  )

  const statusOf = (fields: ReadonlyArray<FieldName>): FormSectionStatus => {
    const count = fields.reduce((sum, field) => sum + at(field).length, 0)
    if (count > 0) return { issues: count }
    return blocking.some((issue) => fields.includes(fieldOf(issue))) ? "pending" : "done"
  }
  const title = document.label.trim() || (isNew ? t("editor.newTitle") : document.name)
  const renamed = !isNew && document.name !== draft.previous && holders.length > 0

  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          size="detail"
          sticky={false}
          breadcrumb={breadcrumb}
          leading={<SchemaIcon type={document.schema} mine size={36} />}
          actions={actions}
          description={
            file !== undefined ? (
              <DraftStatus
                state={
                  unmade && (autosave.state === "idle" || (!dirty && autosave.state === "failed"))
                    ? "unborn"
                    : autosave.state
                }
              />
            ) : (
              <span title={entry?.file}>
                {t("editor.fileIs")}{" "}
                <span className="font-mono text-mono-sm">{`schemas/${draft.previous}.json`}</span>
              </span>
            )
          }
        />
      }
    >
      {unmade && dirty && makeFailure !== null ? (
        <Banner
          tone="danger"
          icon={TriangleAlert}
          actions={
            <Button variant="secondary" size="sm" icon={RotateCcw} onClick={() => void flush()}>
              {t("editor.retry")}
            </Button>
          }
        >
          <span className="font-medium">{t("editor.createFailed")}</span>
          <span className="block break-words">
            <TextView text={makeFailure} />
          </span>
        </Banner>
      ) : null}
      {stale ? (
        <DraftConflictBanner
          onTakeTheirs={discard}
          onKeepMine={() =>
            // Mine over it: the next write starts from what is there now.
            setStored({ ...state, draft: { ...draft, base: entry?.digest ?? null } })
          }
        />
      ) : null}
      <SchemaColumns
        aside={
          <>
            <TryValue type={document.schema} />
            {isNew ? null : <UsedBy uses={uses} />}
          </>
        }
      >
        <FormSection
          id="schema-identity"
          variant="step"
          icon={Tag}
          step={1}
          title={t("editor.identity")}
          description={t("editor.identityHelp")}
          status={statusOf(["label", "name"])}
        >
          <div className="flex flex-col gap-5">
            <div className="grid gap-5 @[720px]:grid-cols-2">
              <Field id={LABEL} label={t("editor.label")} error={errorOf(at("label"))}>
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid}
                    value={document.label}
                    placeholder={t("editor.labelPlaceholder")}
                    autoFocus={isNew && document.label === ""}
                    onChange={(event) => change(setLabel(draft, event.target.value), "label")}
                  />
                )}
              </Field>
              <Field
                id={NAME}
                label={t("editor.name")}
                help={
                  isNew && draft.nameFollowsLabel
                    ? `${t("editor.nameHelp")} ${t("editor.nameFollows")}`
                    : t("editor.nameHelp")
                }
                error={errorOf(at("name"))}
                warning={renamed ? t("editor.renamed", { count: holders.length }) : undefined}
              >
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid}
                    className="font-mono"
                    autoComplete="off"
                    spellCheck={false}
                    value={document.name}
                    placeholder="review_finding"
                    onChange={(event) => change(setName(draft, event.target.value), "name")}
                  />
                )}
              </Field>
            </div>
            <Field label={t("editor.description")} help={t("editor.descriptionHelp")}>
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
          id="schema-type"
          variant="step"
          icon={Shapes}
          step={2}
          title={t("editor.shape")}
          description={t("editor.shapeHelp")}
          status={statusOf(["schema"])}
        >
          <div
            id={SHAPE}
            tabIndex={-1}
            className="flex min-w-0 scroll-mb-28 flex-col gap-3 outline-hidden"
          >
            <SchemaEditor
              type={document.schema}
              onChange={(type) => change(setSchema(draft, type), "schema")}
              place={byHand}
              name={document.label.trim() || document.name || t("editor.newTitle")}
              schema={isNew ? null : mySchemaName(draft.previous ?? "")}
            />
            <IssueList issues={lines(at("schema"))} />
          </div>
        </FormSection>
        {isRecordType(document.schema) ? (
          <FormSection
            id="schema-items"
            variant="step"
            icon={KeyRound}
            step={3}
            title={t("editor.items")}
            description={t("editor.itemsHelp")}
            status={statusOf(["keyField", "labelField"])}
          >
            <IdentityFields
              type={document.schema}
              document={document}
              errorOfKey={errorOf(at("keyField"))}
              errorOfLabel={errorOf(at("labelField"))}
              onKey={(field) => change(setKeyField(draft, field), "keyField")}
              onLabel={(field) => change(setLabelField(draft, field), "labelField")}
            />
          </FormSection>
        ) : null}
        <FormActionBar
          persistent
          width="full"
          dirty={dirty || unread !== null}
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
      </SchemaColumns>
    </DockedPage>
  )
}
