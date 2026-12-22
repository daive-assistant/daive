import {
  type CatalogSnapshot,
  DEFAULT_LATE,
  type Issue,
  issueText,
  pageField,
  parseSubjectKey,
  Refused,
  type Text,
  whenText,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  DataList,
  EditorLayout,
  ErrorState,
  Field,
  FormActionBar,
  FormOutline,
  FormSection,
  type FormSectionStatus,
  Input,
  IssueList,
  Page,
  PageHeader,
  PageNotFound,
  PreviewCard,
  Select,
  SkeletonText,
} from "@daive/sdk/ui"
import {
  catalogValueAtom,
  causeTextOf,
  DockedPage,
  type DockedPageProps,
  DraftStatus,
  hrefOf,
  isConnectionLost,
  navigate,
  type PageProps,
  useAutosave,
  useDraftPage,
  useLaunch,
  usePageContext,
  useQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  CalendarClock,
  FileQuestion,
  FolderGit2,
  History,
  ListChecks,
  RotateCcw,
  ShieldCheck,
  Tag,
  Trash2,
  TriangleAlert,
  Zap,
} from "lucide-react"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import { LABEL_AT_MOST, type ScheduleDocument, workspaceFor } from "../../shared/document.ts"
import { draftRoute, listRoute, scheduleRoute } from "../../shared/routes.ts"
import type { ScheduleDraftState, ScheduleEntry } from "../../shared/rpcs.ts"
import { sentenceOf } from "../../shared/sentence.ts"
import { useAuthorDock } from "../components/AuthorDock.tsx"
import { StartsSection } from "../components/editor/StartsSection.tsx"
import { WhatSection } from "../components/editor/WhatSection.tsx"
import { WhenSection } from "../components/editor/WhenSection.tsx"
import { SentenceField, useSentenceContext } from "../components/Sentence.tsx"
import { type ScheduleWorld, useScheduleWorld } from "../components/world.ts"
import {
  createScheduleDraftAtom,
  discardScheduleDraftAtom,
  type EditorState,
  editorStateAtom,
  PLUGIN_ID,
  promoteScheduleDraftAtom,
  saveScheduleAtom,
  scheduleDraftFileAtom,
  schedulesAtom,
  writeScheduleDraftAtom,
} from "../data/atoms.ts"
import {
  copyOf,
  draftOf,
  type EditorDraft,
  editorIssues,
  emptyDocument,
  isDirty,
  isFilled,
  isOnce,
  SECTIONS,
  type SectionId,
  sameDocument,
  sectionOf,
  withLate,
  withSentence,
  withWhen,
  withWorkspace,
} from "../model/editor.ts"
import { labelOf } from "../model/label.ts"
import { startLineOf } from "../model/startLine.ts"

const ICONS = {
  identity: Tag,
  when: CalendarClock,
  what: Zap,
  where: FolderGit2,
  starts: ShieldCheck,
} as const satisfies Record<SectionId, typeof Tag>

const anchorOf = (section: SectionId): string => `schedule-${section}`

/** Scrolls to the section of `issue` and puts the focus in it. */
const reveal = (issue: Issue) => {
  requestAnimationFrame(() => {
    const element = document.getElementById(anchorOf(sectionOf(issue)))
    if (element === null) return
    element.scrollIntoView({ block: "center", behavior: "smooth" })
    element
      .querySelector<HTMLElement>("input, textarea, [role=radio], [role=combobox]")
      ?.focus({ preventScroll: true })
  })
}

const useListStep = () => {
  const t = useT(ScheduleMessages)
  return { label: t("page.title"), href: hrefOf(listRoute()) }
}

/** What a new schedule's editor writes to while I type. */
interface DraftFile {
  readonly id: string
  readonly made: boolean
  readonly origin: string | null
  readonly onWritten: (entry: ScheduleEntry) => void
  readonly onMade: () => void
}

interface EditorProps {
  /** Where the editor starts when nothing is kept: the file, or the draft on disk. */
  readonly initial: EditorDraft
  readonly stateKey: string
  readonly world: ScheduleWorld
  readonly catalog: CatalogSnapshot | null
  /** The file as it is on disk now; `null`: a new schedule's draft, not made yet. */
  readonly entry: ScheduleEntry | null
}

/**
 * The form of a schedule, the same for a new one and one of mine: a sentence that fills it, then
 * its name, its moment, what it runs, where and how. `draftFile`: a new one, whose draft follows
 * what I type (Claude reads it) and which « Create the schedule » turns into a file, on here, as a
 * dry run or asking me first.
 */
const useEditor = ({
  initial,
  stateKey,
  world,
  catalog,
  entry,
  draftFile,
  said,
}: EditorProps & {
  readonly draftFile: DraftFile | null
  /** The sentence it was filled with. */
  readonly said: string
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const f = useFormatters()
  const launch = useLaunch()
  const save = useAtomSet(saveScheduleAtom, { mode: "promiseExit" })
  const promote = useAtomSet(promoteScheduleDraftAtom, { mode: "promiseExit" })
  const createDraft = useAtomSet(createScheduleDraftAtom, { mode: "promiseExit" })
  const writeDraft = useAtomSet(writeScheduleDraftAtom, { mode: "promiseExit" })
  const [stored, setStored] = useAtom(editorStateAtom(stateKey))
  const [sentence, setSentence] = useState(said)
  const [serverIssues, setServerIssues] = useState<ReadonlyArray<Issue>>([])
  const [failure, setFailure] = useState<ReactNode>(null)
  const [pending, setPending] = useState(false)

  // What I changed is kept while I am elsewhere; back to where it started, it follows the file.
  const state: EditorState =
    stored !== null && isDirty(stored.draft)
      ? stored
      : { draft: initial, touched: stored?.touched ?? [], showAll: stored?.showAll ?? false }
  const { draft } = state
  const { document } = draft
  const isNew = draftFile !== null
  const dirty = isDirty(draft)
  // The file changed under my unsaved edits: Claude wrote in it, or a pull brought another.
  const stale = dirty && entry !== null && entry.digest !== draft.base
  const once = isNew && document.when._tag === "Once" ? document.when : null
  const own = editorIssues(document, catalog, world.zone, world.now)
  const blocking = isNew ? own.filter((issue) => !isOnce(issue)) : own
  const shown = [
    ...blocking.filter(
      (issue) => !isNew || state.showAll || state.touched.includes(sectionOf(issue)),
    ),
    ...serverIssues.filter((one) => !blocking.some((mine) => mine.code === one.code)),
  ]

  // A draft on disk is written as I type, a moment after; a new one is made by its first write,
  // under an id known before, so that there is one whatever I do meanwhile.
  const unmade = draftFile !== null && !draftFile.made
  const [makeFailure, setMakeFailure] = useState<Text | null>(null)
  const makeFailureRef = useRef<Text | null>(null)
  const autosave = useAutosave({
    key: JSON.stringify(document),
    dirty: draftFile !== null && dirty && !stale && !pending,
    ...(unmade ? { delay: 0 } : {}),
    save: async () => {
      if (draftFile === null) return true
      const { id, made, origin } = draftFile
      const create = async (): Promise<ScheduleEntry | null> => {
        const exit = await createDraft({ payload: { id, document, origin } })
        makeFailureRef.current = Exit.isFailure(exit) ? causeTextOf(exit.cause) : null
        setMakeFailure(makeFailureRef.current)
        return Exit.isSuccess(exit) ? exit.value : null
      }
      const write = async (base: string | null): Promise<ScheduleEntry | null> => {
        const exit = await writeDraft({ payload: { id, document, base } })
        return Exit.isSuccess(exit) ? exit.value : null
      }
      // Asked by a message to Claude or by « Create », with nothing of mine to write.
      if (made && !dirty) return true
      let now = made ? await write(draft.base) : await create()
      // Made already by an answer that never came back: what I typed since is written over it.
      if (!made && now !== null && (now.document === null || !sameDocument(now.document, document)))
        now = await write(now.digest)
      if (now === null) return false
      const { digest } = now
      draftFile.onWritten(now)
      // What I typed since stays mine; what was written is the draft's from now on.
      setStored((current) =>
        current === null
          ? null
          : { ...current, draft: { ...current.draft, saved: document, base: digest } },
      )
      if (!made) draftFile.onMade()
      return true
    },
  })
  const { flush } = autosave
  /** The draft on disk before something is done with it: `null`, or why it could not be made. */
  const ensureMade = useCallback(
    async (): Promise<Text | null> =>
      (await flush())
        ? null
        : (makeFailureRef.current ?? ScheduleMessages.text("draft.createFailed")),
    [flush],
  )

  // Closing the tab loses what is not saved: the browser asks. Another page keeps it.
  const unwritten = dirty && (draftFile === null || unmade)
  useEffect(() => {
    if (!unwritten) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unwritten])

  const change = (next: ScheduleDocument, ...sections: ReadonlyArray<SectionId>) => {
    setStored({
      ...state,
      draft: { ...draft, document: next },
      touched: [...new Set([...state.touched, ...sections])],
    })
    setServerIssues([])
    setFailure(null)
  }
  const discard = () => {
    setStored(null)
    setServerIssues([])
    setFailure(null)
  }
  const showAll = (issues: ReadonlyArray<Issue>) => {
    setStored({ ...state, showAll: true })
    const [first] = issues
    if (first !== undefined) reveal(first)
  }

  const submit = async () => {
    if (pending || (!dirty && !isNew)) return
    if (blocking.length > 0) return showAll(blocking)
    const saved = { ...document, label: document.label.trim() }
    const subject = parseSubjectKey(saved.action)
    if (once !== null) {
      // One time is a launch: its dialog opens, for me to confirm. The draft stays as it is.
      if (subject === null) return
      const workspace =
        saved.workspace === undefined ? null : workspaceFor(saved.workspace, world.workspaces ?? [])
      launch({
        targets: [],
        subject,
        prefill: {
          inputs: saved.inputs,
          workspace: workspace?.id ?? null,
          start: { _tag: "NotBefore", at: once.at },
        },
      })
      return
    }
    setPending(true)
    if (unmade) {
      const refusal = await ensureMade()
      if (refusal !== null) {
        setPending(false)
        setFailure(<TextView text={refusal} />)
        return
      }
    }
    const exit =
      draftFile === null
        ? await save({
            payload: { name: entry?.name ?? "", document: saved, base: draft.base ?? "" },
          })
        : await promote({ payload: { id: draftFile.id, document: saved } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      setStored(null)
      navigate(scheduleRoute(exit.value.name), { replace: isNew })
      return
    }
    const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
    if (error instanceof Refused && error.issues !== undefined && error.issues.length > 0) {
      setServerIssues(error.issues)
      showAll(error.issues)
    }
    setFailure(
      isConnectionLost(Cause.squash(exit.cause)) ? (
        t(isNew ? "form.notCreated" : "form.notSaved")
      ) : (
        <TextView text={causeTextOf(exit.cause)} />
      ),
    )
  }
  const submitRef = useRef(submit)
  submitRef.current = submit
  useShortcut(
    {
      id: `${PLUGIN_ID}.save`,
      keys: ["mod+s"],
      scope: "editor",
      group: ScheduleMessages.text("shortcut.group"),
      label: ScheduleMessages.text("shortcut.save"),
      run: () => void submitRef.current(),
    },
    [],
  )

  const late = document.late ?? DEFAULT_LATE
  const start = startLineOf(
    document.action,
    world.kindOf(document.action),
    document.when,
    world.zone,
  )
  const workspaces = world.workspaces ?? []
  const workspace =
    document.workspace === undefined ? null : workspaceFor(document.workspace, workspaces)
  const launchable = world.launchableOf(document.action)
  const issuesOf = (section: SectionId) => shown.filter((issue) => sectionOf(issue) === section)
  const statusOf = (section: SectionId): FormSectionStatus => {
    const issues = issuesOf(section).length
    if (issues > 0) return { issues }
    return isFilled(document, section) ? "done" : "pending"
  }
  const body = (section: SectionId): ReactNode => {
    switch (section) {
      case "identity":
        return (
          <Field label={t("form.label")} required>
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={document.label}
                maxLength={LABEL_AT_MOST}
                placeholder={t("editor.labelPlaceholder")}
                onChange={(event) => change({ ...document, label: event.target.value }, "identity")}
              />
            )}
          </Field>
        )
      case "when":
        return (
          <WhenSection
            when={document.when}
            late={late}
            world={world}
            offersOnce={isNew}
            onChange={(when) => change(withWhen(document, when), "when")}
          />
        )
      case "what":
        return (
          <WhatSection
            document={document}
            world={world}
            onChange={(next) => change(next, "what")}
          />
        )
      case "where":
        return (
          <Field label={t("form.workspace")} required help={t("form.workspaceHelp")}>
            {(ids) => (
              <Select<string>
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={workspace?.id ?? null}
                placeholder={document.workspace?.name ?? t("form.workspaceNone")}
                options={workspaces.map((one) => ({ value: one.id, label: one.name }))}
                onChange={(id) => {
                  const picked = workspaces.find((one) => one.id === id)
                  if (picked !== undefined) change(withWorkspace(document, picked), "where")
                }}
              />
            )}
          </Field>
        )
      case "starts":
        return (
          <StartsSection
            document={document}
            start={start}
            isNew={isNew}
            onLate={(next) => change(withLate(document, next, draft.saved), "starts")}
          />
        )
    }
  }
  const outline = SECTIONS.map((section) => ({
    id: anchorOf(section),
    title: t(`editor.section.${section}`),
    status: statusOf(section),
    required: section !== "starts",
  }))
  const nothing = <span className="text-tertiary">{t("editor.summary.nothing")}</span>

  const form = (
    <div className="flex flex-col gap-4">
      {unmade && dirty && makeFailure !== null ? (
        <Banner
          tone="danger"
          icon={TriangleAlert}
          actions={
            <Button variant="secondary" size="sm" icon={RotateCcw} onClick={() => void flush()}>
              {t("draft.retry")}
            </Button>
          }
        >
          <span className="font-medium">{t("draft.createFailed")}</span>{" "}
          <TextView text={makeFailure} />
        </Banner>
      ) : null}
      {stale ? (
        <Banner
          tone="waiting"
          icon={History}
          actions={
            <>
              <Button variant="secondary" size="sm" icon={RotateCcw} onClick={discard}>
                {t("form.loadTheirs")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  // Mine over it: the next write or save starts from what is there now.
                  setStored({ ...state, draft: { ...draft, base: entry?.digest ?? null } })
                }
              >
                {t("form.keepMine")}
              </Button>
            </>
          }
        >
          {t("editor.stale")}
        </Banner>
      ) : null}
      <EditorLayout
        responsive="container"
        top={<FormOutline variant="chips" sections={outline} />}
        aside={
          <>
            <FormOutline sections={outline} />
            <PreviewCard title={t("editor.summary")} icon={ListChecks}>
              <DataList
                layout="stacked"
                items={[
                  {
                    key: t("editor.summary.when"),
                    value: <TextView text={whenText(document.when)} />,
                  },
                  {
                    key: t("editor.summary.runs"),
                    value:
                      launchable == null
                        ? document.action === ""
                          ? nothing
                          : document.action
                        : text(launchable.label),
                  },
                  {
                    key: t("editor.summary.where"),
                    value: document.workspace?.name ?? nothing,
                  },
                  {
                    key: t("editor.summary.starts"),
                    value: document.action === "" ? nothing : <TextView text={start.text} />,
                  },
                ]}
              />
            </PreviewCard>
          </>
        }
      >
        {isNew ? (
          <section
            aria-label={t("sentence.label")}
            className="rounded-2xl border border-default bg-raised p-5 shadow-xs"
          >
            <SentenceField
              world={world}
              text={sentence}
              onText={setSentence}
              submitLabel={t("sentence.fill")}
              onRead={(read) => change(withSentence(document, read, workspaces), ...SECTIONS)}
            />
          </section>
        ) : null}
        {SECTIONS.map((section, index) => (
          <FormSection
            key={section}
            id={anchorOf(section)}
            variant="step"
            icon={ICONS[section]}
            step={index + 1}
            title={t(`editor.section.${section}`)}
            description={t(`editor.help.${section}`)}
            status={statusOf(section)}
          >
            {body(section)}
            {issuesOf(section).length === 0 ? null : (
              <IssueList
                issues={issuesOf(section).map((issue, at) => (
                  <TextView key={at} text={issueText(issue)} />
                ))}
              />
            )}
          </FormSection>
        ))}
        <p className="text-small text-tertiary">{t("form.noSecret")}</p>
        <FormActionBar
          persistent
          width="full"
          dirty={dirty}
          pending={pending}
          error={failure}
          saveWhenClean={isNew}
          saveLabel={
            once !== null
              ? t("sentence.launchAt", { time: `${f.date(once.at)}, ${f.time(once.at)}` })
              : t(isNew ? "editor.create" : "editor.save")
          }
          idleHint={isNew ? t("editor.idleHint") : undefined}
          issueCount={shown.length}
          onShowIssues={() => {
            const [first] = shown
            if (first !== undefined) reveal(first)
          }}
          closeHref={hrefOf(entry === null || isNew ? listRoute() : scheduleRoute(entry.name))}
          onSave={() => void submit()}
          onDiscard={discard}
        />
      </EditorLayout>
    </div>
  )
  return {
    form,
    document,
    ensureMade: unmade ? ensureMade : undefined,
    status:
      unmade && (autosave.state === "idle" || (!dirty && autosave.state === "failed"))
        ? ("unborn" as const)
        : autosave.state,
  }
}

/** The editor's frame: its header, the form, Claude beside a new one. */
const Frame = ({
  title,
  breadcrumb,
  description,
  dock,
  children,
}: {
  readonly title: string
  readonly breadcrumb: ReadonlyArray<{ readonly label: string; readonly href: string }>
  readonly description: ReactNode
  readonly dock: DockedPageProps["dock"]
  readonly children: ReactNode
}) => (
  <DockedPage
    dock={dock}
    header={
      <PageHeader
        title={title}
        documentTitle={title}
        size="detail"
        sticky={false}
        breadcrumb={breadcrumb}
        description={description}
      />
    }
  >
    {children}
  </DockedPage>
)

const NewEditor = ({
  id,
  claude,
  said,
  draftFile,
  ...props
}: EditorProps & {
  readonly id: string
  readonly claude: boolean
  readonly said: string
  readonly draftFile: DraftFile
}) => {
  const t = useT(ScheduleMessages)
  const step = useListStep()
  const { form, document, ensureMade, status } = useEditor({ ...props, draftFile, said })
  const dock = useAuthorDock(id, claude, ensureMade)
  return (
    <Frame
      title={document.label.trim() === "" ? t("editor.newTitle") : document.label}
      breadcrumb={[step]}
      description={<DraftStatus state={status} />}
      dock={dock}
    >
      {form}
    </Frame>
  )
}

const EditEditor = (props: EditorProps & { readonly entry: ScheduleEntry }) => {
  const t = useT(ScheduleMessages)
  const step = useListStep()
  const { entry } = props
  const { form, document } = useEditor({ ...props, draftFile: null, said: "" })
  return (
    <Frame
      title={document.label.trim() === "" ? entry.name : document.label}
      breadcrumb={[step, { label: labelOf(entry), href: hrefOf(scheduleRoute(entry.name)) }]}
      description={
        <span title={entry.file}>
          {t("editor.fileIs")}{" "}
          <span className="font-mono text-[13px]">{`schedules/${entry.name}.json`}</span>
        </span>
      }
      dock={null}
    >
      {form}
    </Frame>
  )
}

export const Loading = () => {
  const t = useT(ScheduleMessages)
  const label = t("editor.loading")
  return (
    <Page header={<PageHeader title={label} documentTitle={label} size="detail" />}>
      <div role="status" aria-label={label}>
        <SkeletonText lines={6} />
      </div>
    </Page>
  )
}

const NotFound = ({
  title,
  description,
}: {
  readonly title: string
  readonly description: string
}) => {
  const step = useListStep()
  return (
    <PageNotFound
      title={title}
      description={description}
      icon={FileQuestion}
      breadcrumb={[step]}
      back={step}
    />
  )
}

/** No schedule has the name of the address: its file may be on another branch. */
export const UnknownSchedule = ({ name }: { readonly name: string }) => {
  const t = useT(ScheduleMessages)
  return <NotFound title={t("list.unknown")} description={t("list.unknownHelp", { name })} />
}

const DraftGone = () => {
  const t = useT(ScheduleMessages)
  return <NotFound title={t("draft.goneTitle")} description={t("draft.goneHelp")} />
}

/** What could not be read, and never was: why, and nothing else to show. */
export const Unreadable = ({ cause }: { readonly cause: Cause.Cause<unknown> }) => {
  const t = useT(ScheduleMessages)
  return (
    <Page>
      <ErrorState title={t("list.errorTitle")} message={<TextView text={causeTextOf(cause)} />} />
    </Page>
  )
}

/** The schedules as last read, kept through a failure. */
export const useSchedules = () => {
  const result = useAtomValue(schedulesAtom)
  return { result, all: Option.getOrNull(AsyncResult.value(result)) }
}

/** `/p/schedules/s/:name/edit`: the form of a schedule of mine. */
export const ScheduleEditPage = ({ params }: PageProps) => {
  const name = params.name ?? ""
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("editor"), schedule: pageField.reference(name) },
  })
  const world = useScheduleWorld()
  const catalog = useAtomValue(catalogValueAtom)
  const { result, all } = useSchedules()
  const entry = all?.find((one) => one.name === name)
  const readable = entry === undefined || entry.document !== null
  // A file that does not read has nothing to edit: its page says why.
  useEffect(() => {
    if (!readable) navigate(scheduleRoute(name), { replace: true })
  }, [readable, name])
  if (all === null) {
    return AsyncResult.isFailure(result) ? <Unreadable cause={result.cause} /> : <Loading />
  }
  if (entry === undefined) return <UnknownSchedule name={name} />
  if (entry.document === null || world.workspaces === null) return <Loading />
  return (
    <EditEditor
      key={entry.name}
      stateKey={`edit:${entry.name}`}
      initial={draftOf(entry.document, entry.digest)}
      world={world}
      catalog={catalog ?? null}
      entry={entry}
    />
  )
}

/** A draft whose file does not read (half written, or broken): why, Claude beside it. */
const BrokenDraft = ({ id, entry }: { readonly id: string; readonly entry: ScheduleEntry }) => {
  const t = useT(ScheduleMessages)
  const step = useListStep()
  const dock = useAuthorDock(id, true)
  const discard = useAtomSet(discardScheduleDraftAtom, { mode: "promiseExit" })
  const [failure, setFailure] = useState<Text | null>(null)
  return (
    <Frame
      title={t("editor.newTitle")}
      breadcrumb={[step]}
      description={t("draft.brokenDescription")}
      dock={dock}
    >
      <Banner
        tone="danger"
        icon={TriangleAlert}
        actions={
          <Button
            variant="danger"
            size="sm"
            icon={Trash2}
            onClick={async () => {
              const exit = await discard({ payload: { id } })
              if (Exit.isSuccess(exit)) navigate(listRoute())
              else setFailure(causeTextOf(exit.cause))
            }}
          >
            {t("draft.discard")}
          </Button>
        }
      >
        <span className="flex flex-col gap-1.5">
          {entry.issues.map((issue, index) => (
            <TextView key={index} text={issueText(issue)} />
          ))}
          <code className="font-mono text-[12px] text-secondary">{`drafts/${id}/schedule.json`}</code>
          {failure === null ? null : <TextView text={failure} />}
        </span>
      </Banner>
    </Frame>
  )
}

/** Nothing is followed while the draft is not on disk yet. */
const notMade: Atom.Atom<AsyncResult.AsyncResult<ScheduleDraftState, unknown>> = Atom.make(
  AsyncResult.initial<ScheduleDraftState, unknown>(),
)

/**
 * `/p/schedules/new` (`?say=`, `?from=<name>`, `?claude=1`) and `/p/schedules/d/:id`: the editor of
 * a new schedule, Claude docked beside it. Opening it writes nothing: my first change, or my first
 * message to Claude, makes its draft, which then has its own address. A draft runs nothing.
 */
export const ScheduleDraftPage = ({ params }: PageProps) => {
  const t = useT(ScheduleMessages)
  const query = useQuery()
  const claude = query.get("claude") === "1"
  const { id, start, onMade } = useDraftPage(params.id ?? null, (one) =>
    claude ? `${draftRoute(one)}?claude=1` : draftRoute(one),
  )
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields:
      start === null
        ? { page: pageField.technical("draft"), draft: pageField.technical(id) }
        : { page: pageField.technical("new") },
  })
  const world = useScheduleWorld()
  const catalog = useAtomValue(catalogValueAtom)
  const context = useSentenceContext(world)
  const { result: schedules, all } = useSchedules()
  const result = useAtomValue(start === null ? scheduleDraftFileAtom(id) : notMade)
  // The sentence the address brought, kept once the draft has its own.
  const [said, setSaid] = useState<string>("")
  const say = start?.get("say") ?? said
  useEffect(() => setSaid(say), [say])
  // What my last write left, until the file says it (or says something newer).
  const [written, setWritten] = useState<{
    readonly id: string
    readonly entry: ScheduleEntry
    readonly before: string | null
  } | null>(null)
  const mine = written !== null && written.id === id ? written : null
  const watched: ScheduleDraftState | null = AsyncResult.isSuccess(result)
    ? result.value
    : AsyncResult.isInitial(result) && mine !== null
      ? { _tag: "Draft", entry: mine.entry }
      : null
  const savedAs = watched?._tag === "Gone" ? watched.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(scheduleRoute(savedAs), { replace: true })
  }, [savedAs])

  if (watched?._tag === "Gone") return savedAs === null ? <DraftGone /> : <Loading />
  if (watched === null && start === null) {
    if (!AsyncResult.isFailure(result)) return <Loading />
    // A draft that does not exist is refused; any other failure says why.
    return Option.getOrUndefined(Cause.findErrorOption(result.cause)) instanceof Refused ? (
      <DraftGone />
    ) : (
      <Unreadable cause={result.cause} />
    )
  }
  if (world.workspaces === null || (say !== "" && world.launchables === null)) return <Loading />

  const from = start?.get("from") ?? null
  const source = from === null ? null : (all?.find((one) => one.name === from) ?? null)
  if (watched === null && from !== null) {
    if (all === null) {
      return AsyncResult.isFailure(schedules) ? <Unreadable cause={schedules.cause} /> : <Loading />
    }
    if (source === null || source.document === null) {
      return <NotFound title={t("editor.notFound")} description={t("editor.notFoundHelp")} />
    }
  }
  const followed = watched?.entry ?? null
  const entry =
    followed !== null && mine !== null && followed.digest === mine.before ? mine.entry : followed
  if (entry !== null && entry.document === null) return <BrokenDraft id={id} entry={entry} />
  const empty = emptyDocument(world.workspaces)
  const startsWith =
    source?.document != null
      ? copyOf(source.document, t("draft.copyLabel", { label: labelOf(source) }))
      : say === ""
        ? empty
        : withSentence(empty, sentenceOf(say, context), world.workspaces)
  return (
    <NewEditor
      key={id}
      id={id}
      claude={claude}
      said={say}
      stateKey={`draft:${id}`}
      initial={
        entry?.document != null ? draftOf(entry.document, entry.digest) : draftOf(startsWith, null)
      }
      world={world}
      catalog={catalog ?? null}
      entry={entry}
      draftFile={{
        id,
        made: entry !== null,
        origin: from === null ? null : `copy:${from}`,
        onWritten: (next) =>
          setWritten({ id, entry: next, before: followed === null ? null : followed.digest }),
        onMade,
      }}
    />
  )
}
