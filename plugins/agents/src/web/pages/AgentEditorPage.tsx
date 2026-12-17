import {
  type CatalogSnapshot,
  type Issue,
  issueText,
  pageField,
  Refused,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  EditorLayout,
  ErrorState,
  FormActionBar,
  FormOutline,
  FormSection,
  type FormSectionStatus,
  Page,
  PageHeader,
  PageNotFound,
  SkeletonText,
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
  usePageContext,
  useQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Braces,
  Cpu,
  FileOutput,
  FileQuestion,
  FolderGit2,
  Gauge,
  History,
  Plug,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  Signpost,
  Tag,
  Trash2,
  TriangleAlert,
  Zap,
} from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { AgentMessages } from "../../messages.ts"
import { type AgentDocument, emptyDocument } from "../../shared/document.ts"
import { NO_CATALOG } from "../../shared/issues.ts"
import type { AgentEntry } from "../../shared/rpcs.ts"
import { documentOfTemplate, templateOf } from "../../shared/templates.ts"
import { type AuthorSubject, useAuthorDock } from "../components/AuthorDock.tsx"
import { FilePreview, LaunchPreview } from "../components/editor/Aside.tsx"
import { FileIssues } from "../components/editor/parts.tsx"
import {
  AutonomySection,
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
import { SECTION_DESCRIPTIONS, SECTION_DOCS, SECTION_TITLES } from "../components/editor/words.ts"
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
  draftOfSaved,
  duplicateOf,
  editorIssues,
  firstIssue,
  isDirty,
  isFilled,
  issuesByAnchor,
  REQUIRED,
  type SectionId,
  sectionAnchor,
  sectionOfPath,
  sectionsShown,
  shownIssues,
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

/** Scrolls to the element of `issue` and puts the focus in it. */
const reveal = (issue: Issue) => {
  requestAnimationFrame(() => {
    const element =
      document.querySelector<HTMLElement>(`[data-field="${anchorOf(issue)}"]`) ??
      document.getElementById(sectionAnchor(sectionOfPath(issue.at)))
    if (element === null) return
    element.scrollIntoView({ block: "center", behavior: "smooth" })
    const control =
      element.querySelector<HTMLElement>("textarea, input, select") ??
      element.querySelector<HTMLElement>("button, [tabindex]")
    control?.focus({ preventScroll: true })
  })
}

/** The breadcrumb back to my agents. */
const useBreadcrumb = () => {
  const t = useT(AgentMessages)
  return [{ label: t("page.title"), href: hrefOf(listRoute()) }]
}

type EditorCatalog = Pick<CatalogSnapshot, "targetKinds" | "operations" | "tools">

interface EditorProps {
  /** Where the editor starts when nothing is kept: the file, or the draft on disk. */
  readonly initial: Draft
  readonly stateKey: string
  /** What the document is checked against: the core's catalog, empty until it answers. */
  readonly catalog: EditorCatalog
  /** The keys other agents have: a key taken shows as I type. */
  readonly taken: ReadonlySet<string>
  /** The file as it is on disk now. */
  readonly entry: AgentEntry
  /** The author docked beside the form: what it is tied to. */
  readonly author: AuthorSubject
  /** The dock opens unfolded ("Change with Claude", `?claude=1`). */
  readonly claude: boolean
  /**
   * A draft on disk: what I type is written there as I go (Claude reads it), and "Create the
   * agent" saves it once into my agents. `onWritten` gives what the write left on disk.
   */
  readonly draftFile?:
    | { readonly id: string; readonly onWritten: (entry: AgentEntry) => void }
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
  const writeDraft = useAtomSet(writeAgentDraftAtom, { mode: "promiseExit" })
  const setSaved = useAtomSet(savedAgentAtom)
  const dock = useAuthorDock(author, claude)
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

  const document = draft.document
  const isNew = draft.previous === null
  const dirty = isDirty(draft)
  // The file changed under my unsaved edits: Claude wrote in it, or another tab saved it.
  const stale = dirty && entry.digest !== draft.base
  const found = editorIssues(draft, catalog, taken)
  const blocking = found.blocking
  const environment = found.environment
  const shown = [
    ...shownIssues(blocking, { isNew, showAll: state.showAll, touched: state.touched }),
    ...serverIssues.filter(
      (one) => !blocking.some((own) => own.code === one.code && own.at === one.at),
    ),
  ]
  const byAnchor = issuesByAnchor(shown)
  const bySection = countBySection(shown)

  // A draft on disk is written as I type, a moment after: Claude reads what I wrote. Not while
  // "Create the agent" saves it: the save takes what I typed, and the draft is gone after it.
  const autosave = useAutosave({
    key: JSON.stringify(document),
    dirty: draftFile !== undefined && dirty && !stale && !pending,
    save: async () => {
      if (draftFile === undefined) return true
      const exit = await writeDraft({
        payload: { id: draftFile.id, document, base: draft.base },
      })
      if (Exit.isFailure(exit)) return false
      draftFile.onWritten(exit.value)
      // What I typed since stays mine; what was written is the draft's from now on.
      setStored((current) =>
        current === null
          ? null
          : { ...current, draft: { ...current.draft, saved: document, base: exit.value.digest } },
      )
      return true
    },
  })

  // Closing the tab loses what is not saved: the browser asks. Another page keeps it.
  useEffect(() => {
    if (!dirty || draftFile !== undefined) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty, draftFile])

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
  const discard = () => {
    setStored(null)
    setServerIssues([])
    setFailure(null)
  }

  const submit = async () => {
    if (pending) return
    if (!dirty && !isNew) return
    if (blocking.length > 0) {
      setStored({ ...state, showAll: true })
      const first = firstIssue(blocking)
      if (first !== null) reveal(first)
      return
    }
    setPending(true)
    const exit =
      draftFile === undefined
        ? await save({ payload: { document, previous: draft.previous, base: draft.base } })
        : await promote({ payload: { id: draftFile.id, document } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      setStored(null)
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
    change,
    touch,
    issues: byAnchor,
    environment,
    kinds,
    operations: catalog.operations,
    offered: catalog.tools.filter((one) => one.offered),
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
  const outline = sections.map((section) => ({
    id: sectionAnchor(section),
    title: t(SECTION_TITLES[section]),
    status: statusOf(section),
    required: REQUIRED.has(section),
  }))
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
              <DraftStatus state={autosave.state} />
            ) : (
              <span title={entry.file}>
                {t("editor.fileIs")} <span className="font-mono text-[13px]">{file}</span>
              </span>
            )
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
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
                    setStored({ ...state, draft: { ...draft, base: entry.digest } })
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
        <EditorLayout
          responsive="container"
          top={<FormOutline variant="chips" sections={outline} />}
          aside={
            <>
              <FormOutline sections={outline} />
              <LaunchPreview document={document} kinds={kinds} />
              <FilePreview draft={draft} />
            </>
          }
        >
          {sections.map((section, index) => (
            <FormSection
              key={section}
              id={sectionAnchor(section)}
              variant="step"
              icon={ICONS[section]}
              step={index + 1}
              title={t(SECTION_TITLES[section])}
              description={t(SECTION_DESCRIPTIONS[section])}
              optional={!REQUIRED.has(section) && section !== "autonomy"}
              status={statusOf(section)}
              docs={<SectionDocs section={section} />}
            >
              {body(section)}
            </FormSection>
          ))}
          <FormActionBar
            persistent
            width="full"
            dirty={dirty}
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
            onSave={() => void submit()}
            onDiscard={discard}
          />
        </EditorLayout>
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

/**
 * `/p/agents/new` (`?template=<id>`, `?from=<name>`, `?claude=1`): makes a draft on disk at once,
 * empty, from a template or a copy (or what a proposal put in the editor), then opens its editor.
 */
export const AgentNewPage = () => {
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("new") },
  })
  const t = useT(AgentMessages)
  const text = useText()
  const query = useQuery()
  const { agents, all } = useAgents()
  const [stored, setStored] = useAtom(agentDraftAtom(draftKey(null)))
  const create = useAtomSet(createAgentDraftAtom, { mode: "promiseExit" })
  const [failure, setFailure] = useState<ReactNode>(null)
  const started = useRef(false)
  const templateId = query.get("template")
  const from = query.get("from")
  const claude = query.get("claude") === "1"
  const template = templateId === null ? undefined : templateOf(templateId)
  const source = from === null ? undefined : all?.find((one) => one.name === from)
  const waiting = from !== null && all === null && AsyncResult.isInitial(agents)
  // A copy needs the agents: when they could not be read, say so rather than "not found".
  const unreadable = from !== null && all === null && AsyncResult.isFailure(agents)
  const missing =
    (from !== null &&
      !waiting &&
      !unreadable &&
      (source === undefined || source.document === null)) ||
    (templateId !== null && template === undefined)

  useEffect(() => {
    if (started.current || waiting || missing || unreadable) return
    started.current = true
    const taken = new Set((all ?? []).map((one) => one.name))
    // What a proposal of the author put in the editor, if it is there.
    const proposed = stored !== null && isDirty(stored.draft) ? stored.draft.document : null
    const document: AgentDocument =
      source?.document != null
        ? duplicateOf(source.document, t("editor.copyOf", { label: source.document.label }), taken)
            .document
        : template !== undefined
          ? documentOfTemplate(template, text)
          : (proposed ?? emptyDocument())
    const origin =
      template !== undefined ? `template:${template.id}` : from !== null ? `copy:${from}` : null
    void create({ payload: { document, origin } }).then((exit) => {
      if (Exit.isFailure(exit)) {
        started.current = false
        setFailure(<TextView text={causeTextOf(exit.cause)} />)
        return
      }
      if (proposed !== null) setStored(null)
      navigate(draftRoute(exit.value.id, claude), { replace: true })
    })
  }, [
    waiting,
    missing,
    unreadable,
    all,
    source,
    template,
    from,
    stored,
    create,
    setStored,
    t,
    text,
    claude,
  ])

  if (unreadable && AsyncResult.isFailure(agents)) {
    return <Unreadable cause={<TextView text={causeTextOf(agents.cause)} />} />
  }
  if (missing) return <NotFound />
  if (failure !== null) {
    return (
      <Page>
        <ErrorState title={t("draft.createFailed")} message={failure} />
      </Page>
    )
  }
  return <Loading />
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

/**
 * `/p/agents/d/:id`: the editor of a draft on disk, Claude docked beside it writing its
 * `agent.json`; what I type is written there too, and the first "Create the agent" names it.
 */
export const AgentDraftPage = ({ params }: PageProps) => {
  const id = params.id ?? ""
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("draft"), draft: pageField.technical(id) },
  })
  const query = useQuery()
  const result = useAtomValue(agentDraftFileAtom(id))
  const { all } = useAgents()
  const catalog = useCatalog()
  // What my last write left, until the file says it (or says something newer).
  const [written, setWritten] = useState<{
    readonly entry: AgentEntry
    readonly before: string
  } | null>(null)
  const watched = AsyncResult.isSuccess(result) ? result.value : null
  const savedAs = watched?._tag === "Gone" ? watched.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(editorRoute(savedAs), { replace: true })
  }, [savedAs])
  if (AsyncResult.isInitial(result)) return <Loading />
  if (watched === null) {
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
  if (watched._tag === "Gone") return savedAs === null ? <DraftGone /> : <Loading />
  const entry =
    written !== null && watched.entry.digest === written.before ? written.entry : watched.entry
  if (entry.document === null) return <BrokenDraft id={id} entry={entry} />
  return (
    <Editor
      key={id}
      stateKey={fileDraftKey(id)}
      initial={draftOfFile(entry.document, entry.digest)}
      catalog={catalog}
      taken={new Set((all ?? []).map((one) => one.name))}
      entry={entry}
      author={{ draft: id }}
      claude={query.get("claude") === "1"}
      draftFile={{
        id,
        onWritten: (next) => setWritten({ entry: next, before: watched.entry.digest }),
      }}
    />
  )
}
