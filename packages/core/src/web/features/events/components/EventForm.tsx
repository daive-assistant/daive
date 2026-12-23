import {
  type CustomEventEntry,
  CustomEventsMessages,
  customEventIssues,
  customEventName,
  type Issue,
  issueOf,
  issueText,
  Refused,
  type Text,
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
import { Braces, CircleCheck, RotateCcw, Tag, TriangleAlert } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import {
  createEventDraftAtom,
  type EditorState,
  editorStateAtom,
  promoteEventDraftAtom,
  savedEventAtom,
  saveEventAtom,
  writeEventDraftAtom,
} from "../data/events.ts"
import { EventsWebMessages } from "../messages.ts"
import { LIST, mineRoute } from "../model/addresses.ts"
import {
  type Draft,
  isDirty,
  saidBy,
  setData,
  setDescription,
  setLabel,
  setName,
} from "../model/draft.ts"
import {
  EventColumns,
  EventIcon,
  HowToRecord,
  LastRecorded,
  UsedBy,
  useRulesOn,
} from "./EventBits.tsx"
import { useEventBreadcrumb } from "./EventStates.tsx"
import { useEventDock } from "./useEventDock.ts"

const NAME = "event-name"
const LABEL = "event-label"
const SHAPE = "event-data"
const FIELDS = ["label", "name", "data"] as const
type FieldName = (typeof FIELDS)[number]
/** The control of a field, which a problem leads to. */
const CONTROLS: Readonly<Record<FieldName, string>> = { label: LABEL, name: NAME, data: SHAPE }

const fieldOf = (issue: Issue): FieldName =>
  FIELDS.find((one) => issue.at === one || issue.at?.startsWith(`${one}.`)) ?? "data"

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

export interface EventFormProps {
  /** Where the editor starts when I changed nothing: the file, or what a new one starts from. */
  readonly initial: Draft
  /** The file as it is on disk now; `null` for a draft not made yet. */
  readonly entry: CustomEventEntry | null
  /** The names my other events have. */
  readonly taken: ReadonlySet<string>
  /** Claude's side shows at once. */
  readonly claude: boolean
  /** The buttons of the header (an event of mine: duplicate, delete). */
  readonly actions?: ReactNode
  /**
   * A new event: what I type is written in its draft as I go, since Claude reads it there, and
   * « Create » saves it once among my events. Its first write makes it, under its `id`.
   */
  readonly file?:
    | {
        readonly id: string
        readonly made: boolean
        readonly origin: string | null
        readonly onWritten: (entry: CustomEventEntry) => void
        readonly onMade: () => void
      }
    | undefined
}

/**
 * The editor of one event: its label, its name, its data as fields or as JSON, with how to
 * record it and what starts on it beside, and Claude docked on the right.
 */
export const EventForm = ({ initial, entry, taken, claude, actions, file }: EventFormProps) => {
  const t = useT(EventsWebMessages)
  const breadcrumb = useEventBreadcrumb()
  const save = useAtomSet(saveEventAtom, { mode: "promiseExit" })
  const promote = useAtomSet(promoteEventDraftAtom, { mode: "promiseExit" })
  const createDraft = useAtomSet(createEventDraftAtom, { mode: "promiseExit" })
  const writeDraft = useAtomSet(writeEventDraftAtom, { mode: "promiseExit" })
  const setSaved = useAtomSet(savedEventAtom)
  const place = file === undefined ? `event:${initial.previous}` : `event-draft:${file.id}`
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

  const byHand = `${place}:data`
  const unread = useUnreadProblem([byHand])
  const dropUnread = useDropUnread()
  const own = [
    ...customEventIssues(document),
    ...(taken.has(document.name)
      ? [issueOf(CustomEventsMessages.text("issue.nameTaken", { name: document.name }), "name")]
      : []),
  ]
  const blocking = [...own, ...(unread === null ? [] : [issueOf(unread, "data")])]
  // A new event says what is missing once I passed there, never as it opens.
  const shown = [
    ...own.filter((issue) => !isNew || state.showAll || state.touched.includes(fieldOf(issue))),
    ...(unread !== null && state.showAll ? [issueOf(unread, "data")] : []),
    ...serverIssues.filter((one) => !own.some((mine) => mine.at === one.at)),
  ]
  const at = (field: FieldName) => shown.filter((issue) => fieldOf(issue) === field)
  const reveal = (issues: ReadonlyArray<Issue>) => {
    const field = FIELDS.find((one) => issues.some((issue) => fieldOf(issue) === one))
    if (field === undefined) return
    const control = globalThis.document.getElementById(CONTROLS[field])
    // What is wrong with its data is told under it, however long it is.
    control?.scrollIntoView({ block: field === "data" ? "end" : "center" })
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
      const write = async (base: string | null): Promise<CustomEventEntry | null> => {
        const exit = await writeDraft({ payload: { id, document, base } })
        return Exit.isSuccess(exit) ? exit.value : null
      }
      const create = async (): Promise<CustomEventEntry | null> => {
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
        : (makeFailureRef.current ?? EventsWebMessages.text("editor.createFailed")),
    [flush],
  )
  const dock = useEventDock(
    file === undefined
      ? { _tag: "Event", name: initial.previous ?? document.name }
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

  const rules = useRulesOn(customEventName(draft.previous ?? ""))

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
      toast({ tone: "success", icon: CircleCheck, title: t("editor.saved") })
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
      id: "core.events.save",
      keys: ["mod+s"],
      scope: "editor",
      group: EventsWebMessages.text("title"),
      label: EventsWebMessages.text("editor.save"),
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
  const renamed = !isNew && document.name !== draft.previous && rules.length > 0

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
          leading={<EventIcon mine size={36} />}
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
                <span className="font-mono text-mono-sm">{`events/${draft.previous}.json`}</span>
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
      <EventColumns
        aside={
          <>
            <HowToRecord name={document.name} data={document.data} />
            {draft.previous === null ? null : (
              <>
                <UsedBy name={customEventName(draft.previous)} />
                <LastRecorded name={customEventName(draft.previous)} />
              </>
            )}
          </>
        }
      >
        <FormSection
          id="event-identity"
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
                warning={renamed ? t("editor.renamed", { count: rules.length }) : undefined}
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
                    placeholder="build_finished"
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
          id="event-type"
          variant="step"
          icon={Braces}
          step={2}
          title={t("editor.data")}
          description={t("editor.dataHelp")}
          status={statusOf(["data"])}
        >
          <div
            id={SHAPE}
            tabIndex={-1}
            className="flex min-w-0 scroll-mb-28 flex-col gap-3 outline-hidden"
          >
            <SchemaEditor
              type={document.data}
              onChange={(type) => change(setData(draft, type), "data")}
              place={byHand}
              name={document.label.trim() || document.name || t("editor.newTitle")}
              schema={null}
              fieldsOnly
            />
            <IssueList issues={lines(at("data"))} />
          </div>
        </FormSection>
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
      </EventColumns>
    </DockedPage>
  )
}
