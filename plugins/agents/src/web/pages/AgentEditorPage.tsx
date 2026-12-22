import {
  type CatalogSnapshot,
  type Issue,
  issueOf,
  issueText,
  pageField,
  Refused,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  ErrorState,
  FormActionBar,
  type FormSectionStatus,
  Page,
  PageHeader,
  PageNotFound,
  SkeletonText,
  useWizard,
  Wizard,
} from "@daive/sdk/ui"
import {
  catalogAtom,
  causeTextOf,
  DockedPage,
  DraftStatus,
  hrefOf,
  navigate,
  type PageProps,
  useAutosave,
  useDraftPage,
  useDropUnread,
  usePageContext,
  useQuery,
  useShortcut,
  useUnreadProblem,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  Braces,
  Cpu,
  FileOutput,
  FileQuestion,
  FolderGit2,
  Gauge,
  History,
  ListChecks,
  Plug,
  Radio,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  Signpost,
  Tag,
  Trash2,
  TriangleAlert,
  Zap,
} from "lucide-react"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AgentMessages } from "../../messages.ts"
import type { AgentDocument } from "../../shared/document.ts"
import { NO_CATALOG } from "../../shared/issues.ts"
import type { AgentDraftState, AgentEntry } from "../../shared/rpcs.ts"
import { documentOfTemplate, templateOf } from "../../shared/templates.ts"
import { type AuthorSubject, useAuthorDock } from "../components/AuthorDock.tsx"
import { FilePreview, LaunchPreview, useStepSummaries } from "../components/editor/Aside.tsx"
import { FileIssues } from "../components/editor/parts.tsx"
import {
  AutonomySection,
  ChecksSection,
  IdentitySection,
  InputsSection,
  InstructionsSection,
  LimitsSection,
  ModelSection,
  OutputSection,
  PlacementSection,
  RecommendSection,
  type SectionProps,
  TargetsSection,
  ToolsSection,
} from "../components/editor/Sections.tsx"
import { SubscriptionsSection } from "../components/editor/Subscriptions.tsx"
import {
  SECTION_DESCRIPTIONS,
  SECTION_DOCS,
  SECTION_TITLES,
  STEP_DESCRIPTIONS,
  STEP_TITLES,
} from "../components/editor/words.ts"
import {
  agentDraftAtom,
  agentDraftFileAtom,
  agentsAtom,
  createAgentDraftAtom,
  type DraftState,
  deleteAgentAtom,
  discardAgentDraftAtom,
  draftKey,
  fileDraftKey,
  PLUGIN_ID,
  promoteAgentDraftAtom,
  saveAgentAtom,
  savedAgentAtom,
  writeAgentDraftAtom,
} from "../data/atoms.ts"
import {
  anchorOf,
  countBySection,
  type Draft,
  draftOfFile,
  draftOfNew,
  draftOfSaved,
  duplicateOf,
  editorIssues,
  firstIssue,
  isDirty,
  isFilled,
  issuesByAnchor,
  REQUIRED,
  type SectionId,
  STEP_IDS,
  STEPS,
  sameDocument,
  sectionAnchor,
  sectionOfPath,
  sectionsShown,
  shownIssues,
  stepOf,
} from "../model/editor.ts"
import { draftRoute, editorRoute, listRoute } from "../routes.ts"

const ICONS: Readonly<Record<SectionId, typeof Tag>> = {
  identity: Tag,
  inputs: Braces,
  targets: Zap,
  recommend: Signpost,
  placement: FolderGit2,
  instructions: ScrollText,
  output: FileOutput,
  checks: ListChecks,
  events: Radio,
  model: Cpu,
  autonomy: ShieldCheck,
  tools: Plug,
  limits: Gauge,
}

const SectionDocs = ({ section }: { readonly section: SectionId }) => {
  const t = useT(AgentMessages)
  return (
    <ul>
      {SECTION_DOCS[section].map((key) => (
        <li key={key}>{t(key)}</li>
      ))}
    </ul>
  )
}

/** The breadcrumb back to my agents. */
const useBreadcrumb = () => {
  const t = useT(AgentMessages)
  return [{ label: t("page.title"), href: hrefOf(listRoute()) }]
}

type EditorCatalog = Pick<CatalogSnapshot, "targetKinds" | "operations" | "tools"> &
  Partial<Pick<CatalogSnapshot, "variables">>

/** Whether the file of a draft says what the editor holds. */
const isSameAs = (entry: AgentEntry, document: AgentDocument): boolean =>
  entry.document !== null && sameDocument(entry.document, document)

interface EditorProps {
  /** Where the editor starts when nothing is kept: the file, or the draft on disk. */
  readonly initial: Draft
  readonly stateKey: string
  /** What the document is checked against: the core's catalog, empty until it answers. */
  readonly catalog: EditorCatalog
  /** The keys other agents have: a key taken shows as I type. */
  readonly taken: ReadonlySet<string>
  /** The file as it is on disk now; `null`: a new agent's draft, not made yet. */
  readonly entry: AgentEntry | null
  /** The author docked beside the form: what it is tied to. */
  readonly author: AuthorSubject
  /** The dock opens unfolded ("Change with Claude", `?claude=1`). */
  readonly claude: boolean
  /**
   * A draft: what I type is written there as I go (Claude reads it), and "Create the agent" saves
   * it once into my agents. While it is not `made`, the first write makes it, under its `id`, and
   * says it (`onMade`). `onWritten` gives what a write left on disk; `origin`, what a new one is
   * made from.
   */
  readonly draftFile?:
    | {
        readonly id: string
        readonly made: boolean
        readonly origin: string | null
        readonly onWritten: (entry: AgentEntry) => void
        readonly onMade: () => void
      }
    | undefined
}

const Editor = ({
  initial,
  stateKey,
  catalog,
  taken,
  entry,
  author,
  claude,
  draftFile,
}: EditorProps) => {
  const t = useT(AgentMessages)
  const save = useAtomSet(saveAgentAtom, { mode: "promiseExit" })
  const promote = useAtomSet(promoteAgentDraftAtom, { mode: "promiseExit" })
  const createDraft = useAtomSet(createAgentDraftAtom, { mode: "promiseExit" })
  const writeDraft = useAtomSet(writeAgentDraftAtom, { mode: "promiseExit" })
  const setSaved = useAtomSet(savedAgentAtom)
  const [stored, setStored] = useAtom(agentDraftAtom(stateKey))
  // What I changed is kept while I am elsewhere; a draft back to where it started follows the file.
  const state: DraftState =
    stored !== null && isDirty(stored.draft)
      ? stored
      : {
          draft: initial,
          touched: stored?.touched ?? [],
          showAll: stored?.showAll ?? false,
          origin: null,
        }
  const { draft } = state
  const [serverIssues, setServerIssues] = useState<ReadonlyArray<Issue>>([])
  const [failure, setFailure] = useState<ReactNode>(null)
  const [pending, setPending] = useState(false)
  const instructionsRef = useRef<HTMLTextAreaElement | null>(null)
  // Only a draft finds its step again: an agent of mine opens at its first step at each visit.
  const wizard = useWizard(STEP_IDS, draftFile === undefined ? null : `${PLUGIN_ID}.${stateKey}`)
  /** Shows the step of `issue`, the focus in its field. */
  const reveal = (issue: Issue) => {
    const section = sectionOfPath(issue.at)
    wizard.reveal(
      stepOf(section),
      ...(unread.includes(issue) ? [`#${sectionAnchor(section)} textarea`] : []),
      `[data-field="${anchorOf(issue)}"]`,
      `#${sectionAnchor(section)}`,
    )
  }

  const document = draft.document
  const isNew = draft.previous === null
  const dirty = isDirty(draft)
  // The file changed under my unsaved edits: Claude wrote in it, or another tab saved it.
  const stale = dirty && entry !== null && entry.digest !== draft.base
  const found = editorIssues(draft, catalog, taken)
  const blocking = found.blocking
  const environment = found.environment
  // A JSON Schema written by hand that does not read is in the way of a save too: it would be left
  // out. Told once its step is left (it is taken then, when it reads) or a save was tried.
  const unreadInputs = useUnreadProblem([`${stateKey}:inputs`])
  const unreadOutputs = useUnreadProblem([`${stateKey}:outputs`])
  const unread = [
    ...(unreadInputs === null ? [] : [issueOf(unreadInputs, "inputs")]),
    ...(unreadOutputs === null ? [] : [issueOf(unreadOutputs, "outputs")]),
  ]
  const shown = [
    ...unread.filter(
      (issue) => state.showAll || stepOf(sectionOfPath(issue.at)) !== wizard.current,
    ),
    ...shownIssues(blocking, { isNew, showAll: state.showAll, touched: state.touched }),
    ...serverIssues.filter(
      (one) => !blocking.some((own) => own.code === one.code && own.at === one.at),
    ),
  ]
  const byAnchor = issuesByAnchor(shown)
  const bySection = countBySection(shown)

  // A draft on disk is written as I type, a moment after: Claude reads what I wrote. Not while
  // "Create the agent" saves it: the save takes what I typed, and the draft is gone after it.
  // A new one is made by its first write, at once: writes go one at a time, and the draft's id is
  // known before, so that there is one, whatever I do meanwhile.
  const unmade = draftFile !== undefined && !draftFile.made
  const [makeFailure, setMakeFailure] = useState<Text | null>(null)
  const makeFailureRef = useRef<Text | null>(null)
  const autosave = useAutosave({
    key: JSON.stringify(document),
    dirty: draftFile !== undefined && dirty && !stale && !pending,
    ...(unmade ? { delay: 0 } : {}),
    save: async () => {
      if (draftFile === undefined) return true
      const { id, made, origin } = draftFile
      const told = (failure: Text | null) => {
        makeFailureRef.current = failure
        setMakeFailure(failure)
      }
      const create = async (): Promise<AgentEntry | null> => {
        const exit = await createDraft({ payload: { id, document, origin } })
        told(Exit.isFailure(exit) ? causeTextOf(exit.cause) : null)
        return Exit.isSuccess(exit) ? exit.value.entry : null
      }
      const write = async (base: string | null): Promise<AgentEntry | null> => {
        const exit = await writeDraft({ payload: { id, document, base } })
        return Exit.isSuccess(exit) ? exit.value : null
      }
      // Asked by a message to Claude or by "Create the agent", with nothing of mine to write.
      if (made && !dirty) return true
      let now = made ? await write(draft.base) : await create()
      // Made already by an answer that never came back: what I typed since is written over it.
      if (!made && now !== null && !isSameAs(now, document)) now = await write(now.digest)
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
  /** The draft on disk before something is done with it: `null`, or why it could not be made. */
  const { flush } = autosave
  const ensureMade = useCallback(
    async (): Promise<Text | null> =>
      (await flush()) ? null : (makeFailureRef.current ?? AgentMessages.text("draft.createFailed")),
    [flush],
  )
  const dock = useAuthorDock(author, claude, unmade ? ensureMade : undefined)

  // Closing the tab loses what is not saved: the browser asks. Another page keeps it.
  const unwritten = dirty && (draftFile === undefined || unmade)
  useEffect(() => {
    if (!unwritten) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unwritten])

  const change = (next: Draft, field: string) => {
    setStored({
      ...state,
      draft: next,
      touched: state.touched.includes(field) ? state.touched : [...state.touched, field],
    })
    setServerIssues([])
    setFailure(null)
  }
  const touch = (field: string) => {
    if (!state.touched.includes(field)) setStored({ ...state, touched: [...state.touched, field] })
  }
  const dropUnread = useDropUnread()
  const discard = () => {
    dropUnread(stateKey)
    setStored(null)
    setServerIssues([])
    setFailure(null)
  }

  const submit = async () => {
    if (pending) return
    if (!dirty && !isNew && unread.length === 0) return
    const first = firstIssue([...blocking, ...unread])
    if (first !== null) {
      setStored({ ...state, showAll: true })
      reveal(first)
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
      draftFile === undefined
        ? await save({ payload: { document, previous: draft.previous, base: draft.base } })
        : await promote({ payload: { id: draftFile.id, document } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      setStored(null)
      wizard.forget()
      setSaved(exit.value.name)
      // A draft named goes on in its agent's editor, its conversation beside it.
      if (draftFile !== undefined) navigate(editorRoute(exit.value.name), { replace: true })
      else navigate(listRoute())
      return
    }
    const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
    if (error instanceof Refused && error.issues !== undefined && error.issues.length > 0) {
      setServerIssues(error.issues)
      setStored({ ...state, showAll: true })
      const first = firstIssue(error.issues)
      if (first !== null) reveal(first)
    }
    setFailure(<TextView text={causeTextOf(exit.cause)} />)
  }
  const submitRef = useRef(submit)
  submitRef.current = submit
  useShortcut(
    {
      id: `${PLUGIN_ID}.save`,
      keys: ["mod+s"],
      scope: "editor",
      group: AgentMessages.text("page.title"),
      label: AgentMessages.text("editor.save"),
      run: () => void submitRef.current(),
    },
    [],
  )

  const kinds = catalog.targetKinds
  const sections = sectionsShown(document, kinds)
  const props: SectionProps = {
    draft,
    place: stateKey,
    change,
    touch,
    issues: byAnchor,
    environment,
    kinds,
    operations: catalog.operations,
    offered: catalog.tools.filter((one) => one.offered),
    variables: catalog.variables ?? [],
  }
  const statusOf = (section: SectionId): FormSectionStatus => {
    const issues = bySection.get(section) ?? 0
    if (issues > 0) return { issues }
    if (isFilled(document, section)) return "done"
    return REQUIRED.has(section) ? "pending" : "empty"
  }
  const body = (section: SectionId) => {
    switch (section) {
      case "identity":
        return <IdentitySection {...props} />
      case "inputs":
        return <InputsSection {...props} />
      case "targets":
        return <TargetsSection {...props} />
      case "recommend":
        return <RecommendSection {...props} />
      case "placement":
        return <PlacementSection {...props} />
      case "instructions":
        return <InstructionsSection {...props} editor={instructionsRef} />
      case "output":
        return <OutputSection {...props} />
      case "checks":
        return <ChecksSection {...props} />
      case "events":
        return <SubscriptionsSection {...props} />
      case "model":
        return <ModelSection {...props} />
      case "autonomy":
        return <AutonomySection {...props} />
      case "tools":
        return <ToolsSection {...props} />
      case "limits":
        return <LimitsSection {...props} />
    }
  }
  const summaries = useStepSummaries(kinds)(document)
  const steps = STEP_IDS.map((step) => {
    const mine: ReadonlyArray<SectionId> = STEPS[step]
    return {
      id: step,
      title: t(STEP_TITLES[step]),
      description: t(STEP_DESCRIPTIONS[step]),
      summary: summaries[step],
      sections: sections
        .filter((section) => mine.includes(section))
        .map((section) => ({
          id: sectionAnchor(section),
          icon: ICONS[section],
          title: t(SECTION_TITLES[section]),
          description: t(SECTION_DESCRIPTIONS[section]),
          optional: !REQUIRED.has(section) && section !== "autonomy",
          status: statusOf(section),
          docs: <SectionDocs section={section} />,
          children: body(section),
        })),
    }
  })
  const title =
    document.label.trim() !== "" ? document.label : isNew ? t("editor.newTitle") : document.name
  const file = `agents/${draft.previous ?? document.name}.json`
  // A kind or an operation the project lacks says so here once; the tools' own show in their section.
  const environmentShown = environment.filter((issue) => !(issue.at ?? "").startsWith("tools."))

  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          size="detail"
          sticky={false}
          breadcrumb={useBreadcrumb()}
          description={
            draftFile !== undefined ? (
              <DraftStatus
                state={
                  unmade && (autosave.state === "idle" || (!dirty && autosave.state === "failed"))
                    ? "unborn"
                    : autosave.state
                }
              />
            ) : (
              <span title={entry?.file}>
                {t("editor.fileIs")} <span className="font-mono text-[13px]">{file}</span>
              </span>
            )
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
        {unmade && dirty && makeFailure !== null ? (
          <Banner
            tone="danger"
            icon={TriangleAlert}
            actions={
              <Button
                variant="secondary"
                size="sm"
                icon={RotateCcw}
                onClick={() => void autosave.flush()}
              >
                {t("draft.retry")}
              </Button>
            }
          >
            <span className="font-medium">{t("draft.createFailed")}</span>
            <span className="block break-words">
              <TextView text={makeFailure} />
            </span>
          </Banner>
        ) : null}
        {stale ? (
          <Banner
            tone="waiting"
            icon={History}
            actions={
              <>
                <Button variant="secondary" size="sm" icon={RotateCcw} onClick={discard}>
                  {t("editor.reload")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    // Mine over it: the next write or save starts from what is there now.
                    setStored({ ...state, draft: { ...draft, base: entry?.digest ?? null } })
                  }
                >
                  {t("editor.keepMine")}
                </Button>
              </>
            }
          >
            {t("editor.stale")}
          </Banner>
        ) : null}
        {environmentShown.length === 0 ? null : (
          <Banner tone="waiting" icon={TriangleAlert}>
            <span className="font-medium">{t("editor.environment")}</span>
            {environmentShown.map((issue, index) => (
              <span key={index} className="block">
                <TextView text={issueText(issue)} />
              </span>
            ))}
          </Banner>
        )}
        <Wizard
          {...wizard}
          steps={steps}
          intent={isNew ? "create" : "edit"}
          responsive="container"
          aside={
            <>
              <LaunchPreview document={document} kinds={kinds} />
              <FilePreview draft={draft} />
            </>
          }
          footer={({ previous, next, acts }) => (
            <FormActionBar
              persistent
              width="full"
              dirty={dirty || unread.length > 0}
              pending={pending}
              error={failure}
              saveWhenClean={isNew}
              saveLabel={isNew ? t("editor.create") : t("editor.save")}
              idleHint={isNew ? t("editor.idleHint") : undefined}
              issueCount={shown.length}
              onShowIssues={() => {
                const first = firstIssue(shown)
                if (first !== null) reveal(first)
              }}
              closeHref={hrefOf(listRoute())}
              previous={previous}
              next={next}
              showSave={acts}
              onSave={() => void submit()}
              onDiscard={discard}
            />
          )}
        />
      </div>
    </DockedPage>
  )
}

const Loading = () => {
  const t = useT(AgentMessages)
  return (
    <Page
      header={
        <PageHeader title={t("editor.loading")} documentTitle={t("editor.loading")} size="detail" />
      }
    >
      <div role="status" aria-label={t("editor.loading")}>
        <SkeletonText lines={6} />
      </div>
    </Page>
  )
}

const NotFound = () => {
  const t = useT(AgentMessages)
  return (
    <PageNotFound
      title={t("editor.notFound")}
      description={t("editor.notFoundDescription")}
      icon={FileQuestion}
      breadcrumb={useBreadcrumb()}
      back={{ label: t("editor.back"), href: hrefOf(listRoute()) }}
    />
  )
}

/** The agents could not be read, and never were: why, and nothing else to show. */
const Unreadable = ({ cause }: { readonly cause: ReactNode }) => {
  const t = useT(AgentMessages)
  return (
    <Page>
      <ErrorState title={t("list.errorTitle")} message={cause} />
    </Page>
  )
}

/** A file of the agents' folder that is not an agent: why, where, and how to get rid of it. */
const BrokenFile = ({ entry }: { readonly entry: AgentEntry }) => {
  const t = useT(AgentMessages)
  const remove = useAtomSet(deleteAgentAtom, { mode: "promiseExit" })
  const [confirming, setConfirming] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  useEffect(() => {
    if (!confirming) return
    const timeout = setTimeout(() => setConfirming(false), 6000)
    return () => clearTimeout(timeout)
  }, [confirming])
  return (
    <Page
      header={
        <PageHeader
          title={entry.name}
          documentTitle={entry.name}
          size="detail"
          sticky={false}
          breadcrumb={useBreadcrumb()}
          description={t("editor.brokenDescription")}
        />
      }
    >
      <Banner
        tone="danger"
        icon={TriangleAlert}
        actions={
          <Button
            variant={confirming ? "danger-solid" : "danger"}
            size="sm"
            icon={Trash2}
            onClick={async () => {
              if (!confirming) {
                setConfirming(true)
                return
              }
              const exit = await remove({ payload: { name: entry.name } })
              if (Exit.isSuccess(exit)) navigate(listRoute())
              else setFailure(<TextView text={causeTextOf(exit.cause)} />)
            }}
          >
            {confirming ? t("delete.confirmShort") : t("editor.deleteFile")}
          </Button>
        }
      >
        <span className="flex flex-col gap-1.5">
          <FileIssues issues={entry.issues} />
          <code className="font-mono text-[12px] text-secondary" title={entry.file}>
            agents/{entry.file.split("/").at(-1) ?? `${entry.name}.json`}
          </code>
          {failure}
        </span>
      </Banner>
    </Page>
  )
}

/** The catalog the editor checks a document against: empty until the core answers. */
const useCatalog = (): EditorCatalog => {
  const catalog = useAtomValue(catalogAtom)
  return AsyncResult.isSuccess(catalog) ? catalog.value : NO_CATALOG
}

/** The agents as last read, kept through a failure. */
const useAgents = () => {
  const agents = useAtomValue(agentsAtom)
  const all: ReadonlyArray<AgentEntry> | null = AsyncResult.isSuccess(agents)
    ? agents.value
    : AsyncResult.isFailure(agents)
      ? Option.match(agents.previousSuccess, { onNone: () => null, onSome: (one) => one.value })
      : null
  return { agents, all }
}

/** `/p/agents/a/:name`: an agent of mine, as its file says; `?claude=1` opens Claude beside it. */
export const AgentEditPage = ({ params }: PageProps) => {
  const name = params.name ?? ""
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("editor"), agent: pageField.reference(name) },
  })
  const query = useQuery()
  const { agents, all } = useAgents()
  const catalog = useCatalog()
  if (AsyncResult.isInitial(agents)) return <Loading />
  if (all === null) {
    return (
      <Unreadable
        cause={AsyncResult.isFailure(agents) ? <TextView text={causeTextOf(agents.cause)} /> : null}
      />
    )
  }
  const entry = all.find((one) => one.name === name)
  if (entry === undefined) return <NotFound />
  if (entry.document === null) return <BrokenFile entry={entry} />
  return (
    <Editor
      key={entry.name}
      stateKey={draftKey(entry.name)}
      initial={draftOfSaved(entry.document, entry.digest)}
      catalog={catalog}
      taken={new Set(all.map((one) => one.name).filter((one) => one !== entry.name))}
      entry={entry}
      author={{ agent: entry.name }}
      claude={query.get("claude") === "1"}
    />
  )
}

/** A draft whose `agent.json` does not read (half written, or broken): why, Claude beside it. */
const BrokenDraft = ({ id, entry }: { readonly id: string; readonly entry: AgentEntry }) => {
  const t = useT(AgentMessages)
  const dock = useAuthorDock({ draft: id }, true)
  const discard = useAtomSet(discardAgentDraftAtom, { mode: "promiseExit" })
  const [failure, setFailure] = useState<ReactNode>(null)
  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={t("editor.newTitle")}
          documentTitle={t("editor.newTitle")}
          size="detail"
          sticky={false}
          breadcrumb={useBreadcrumb()}
          description={t("draft.brokenDescription")}
        />
      }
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
              else setFailure(<TextView text={causeTextOf(exit.cause)} />)
            }}
          >
            {t("draft.discard")}
          </Button>
        }
      >
        <span className="flex flex-col gap-1.5">
          <FileIssues issues={entry.issues} />
          <code className="font-mono text-[12px] text-secondary">drafts/{id}/agent.json</code>
          {failure}
        </span>
      </Banner>
    </DockedPage>
  )
}

/** A draft that is no more: thrown away (from another tab), or saved elsewhere. */
const DraftGone = () => {
  const t = useT(AgentMessages)
  return (
    <PageNotFound
      title={t("draft.goneTitle")}
      description={t("draft.goneDescription")}
      icon={FileQuestion}
      breadcrumb={useBreadcrumb()}
      back={{ label: t("editor.back"), href: hrefOf(listRoute()) }}
    />
  )
}

/** What a new agent starts from, as the address of "New agent" says it. */
type Start =
  | { readonly _tag: "Loading" | "Missing" }
  | { readonly _tag: "Unreadable"; readonly cause: ReactNode }
  | { readonly _tag: "Ready"; readonly draft: Draft; readonly origin: string | null }

/**
 * What the editor of a new agent shows before its draft is made: an empty agent, a template
 * (`?template=<id>`) or a copy of one of mine (`?from=<name>`), which needs my agents.
 */
const useStart = (start: URLSearchParams | null): Start => {
  const t = useT(AgentMessages)
  const text = useText()
  const { agents, all } = useAgents()
  const templateId = start?.get("template") ?? null
  const from = start?.get("from") ?? null
  return useMemo((): Start => {
    const ready = (document: AgentDocument | undefined, origin: string | null): Start => ({
      _tag: "Ready",
      draft: draftOfNew(document),
      origin,
    })
    if (from !== null) {
      if (all === null) {
        return AsyncResult.isFailure(agents)
          ? { _tag: "Unreadable", cause: <TextView text={causeTextOf(agents.cause)} /> }
          : { _tag: "Loading" }
      }
      const source = all.find((one) => one.name === from)?.document ?? null
      if (source === null) return { _tag: "Missing" }
      const taken = new Set(all.map((one) => one.name))
      const copy = duplicateOf(source, t("editor.copyOf", { label: source.label }), taken)
      return ready(copy.document, `copy:${from}`)
    }
    if (templateId !== null) {
      const template = templateOf(templateId)
      return template === undefined
        ? { _tag: "Missing" }
        : ready(documentOfTemplate(template, text), `template:${template.id}`)
    }
    return ready(undefined, null)
  }, [agents, all, from, templateId, t, text])
}

/** Nothing is followed while the draft is not on disk yet. */
const notMade: Atom.Atom<AsyncResult.AsyncResult<AgentDraftState, unknown>> = Atom.make(
  AsyncResult.initial<AgentDraftState, unknown>(),
)

/**
 * `/p/agents/new` (`?template=<id>`, `?from=<name>`, `?claude=1`) and `/p/agents/d/:id`: the editor
 * of a draft, Claude docked beside it writing its `agent.json`; what I type is written there too,
 * and the first "Create the agent" names it. "New agent" writes nothing as it opens: my first
 * change, or my first message to Claude, makes the draft, which then has its own address.
 */
export const AgentDraftPage = ({ params }: PageProps) => {
  const claude = useQuery().get("claude") === "1"
  const { id, start, onMade } = useDraftPage(params.id ?? null, (one) => draftRoute(one, claude))
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields:
      start === null
        ? { page: pageField.technical("draft"), draft: pageField.technical(id) }
        : { page: pageField.technical("new") },
  })
  const result = useAtomValue(start === null ? agentDraftFileAtom(id) : notMade)
  const from = useStart(start)
  const { all } = useAgents()
  const catalog = useCatalog()
  // What my last write left, until the file says it (or says something newer).
  const [written, setWritten] = useState<{
    readonly id: string
    readonly entry: AgentEntry
    readonly before: string | null
  } | null>(null)
  const mine = written !== null && written.id === id ? written : null
  // Just made, its file is not followed yet: what its making wrote.
  const watched: AgentDraftState | null = AsyncResult.isSuccess(result)
    ? result.value
    : AsyncResult.isInitial(result) && mine !== null
      ? { _tag: "Draft", id, entry: mine.entry }
      : null
  const savedAs = watched?._tag === "Gone" ? watched.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(editorRoute(savedAs), { replace: true })
  }, [savedAs])
  if (watched?._tag === "Gone") return savedAs === null ? <DraftGone /> : <Loading />
  if (watched === null && start === null) {
    if (AsyncResult.isInitial(result)) return <Loading />
    // A draft that does not exist is refused; any other failure says why.
    return AsyncResult.isFailure(result) &&
      Option.getOrUndefined(Cause.findErrorOption(result.cause)) instanceof Refused ? (
      <DraftGone />
    ) : (
      <Unreadable
        cause={AsyncResult.isFailure(result) ? <TextView text={causeTextOf(result.cause)} /> : null}
      />
    )
  }
  if (watched === null) {
    if (from._tag === "Loading") return <Loading />
    if (from._tag === "Missing") return <NotFound />
    if (from._tag === "Unreadable") return <Unreadable cause={from.cause} />
  }
  const followed = watched?.entry ?? null
  const entry =
    followed !== null && mine !== null && followed.digest === mine.before ? mine.entry : followed
  if (entry !== null && entry.document === null) return <BrokenDraft id={id} entry={entry} />
  return (
    <Editor
      key={id}
      stateKey={fileDraftKey(id)}
      initial={
        entry !== null && entry.document !== null
          ? draftOfFile(entry.document, entry.digest)
          : from._tag === "Ready"
            ? from.draft
            : draftOfNew()
      }
      catalog={catalog}
      taken={new Set((all ?? []).map((one) => one.name))}
      entry={entry}
      author={{ draft: id }}
      claude={claude}
      draftFile={{
        id,
        made: entry !== null,
        origin: from._tag === "Ready" ? from.origin : null,
        onWritten: (next) =>
          setWritten({ id, entry: next, before: followed === null ? null : followed.digest }),
        onMade,
      }}
    />
  )
}
