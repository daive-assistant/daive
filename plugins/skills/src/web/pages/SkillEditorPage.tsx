import { type Issue, pageField, Refused, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  CodeEditor,
  EditorBar,
  EditorLayout,
  ErrorState,
  FormActionBar,
  FormSection,
  type FormSectionStatus,
  Page,
  PageHeader,
  PageNotFound,
  PreviewCard,
  PromptBlock,
  Select,
  SkeletonText,
  useWizard,
  Wizard,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  DockedPage,
  DraftConflictBanner,
  DraftStatus,
  hrefOf,
  navigate,
  type PageProps,
  pluginRoute,
  useAutosave,
  useDraftPage,
  usePageContext,
  useQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  Cpu,
  FileQuestion,
  Files,
  FileText,
  FolderGit2,
  History,
  Link2,
  Lock,
  MousePointerClick,
  RotateCcw,
  ScrollText,
  Settings2,
  Tag,
  TriangleAlert,
  Wrench,
} from "lucide-react"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { SkillsMessages } from "../../messages.ts"
import { invocationOf } from "../../shared/rules.ts"
import {
  type DraftSkill,
  MINE,
  NO_FIELDS,
  SKILL_FILE,
  type SkillDetail,
  type SkillDraftState,
  type SkillFile,
  type SkillPlace,
  samePlace,
} from "../../shared/skill.ts"
import { startingPointOf, startOf } from "../../shared/startingPoints.ts"
import { MakeAgentButton } from "../components/AgentDialog.tsx"
import { DraftFilesList, FilesSection, useOpenedFile } from "../components/editor/FilesSection.tsx"
import {
  ActivationSection,
  AdvancedSection,
  ExecutionSection,
  IdentitySection,
  InstructionsSection,
  InvocationSection,
  type SectionProps,
  ToolsSection,
} from "../components/editor/Sections.tsx"
import { type DockSubject, useSkillDock } from "../components/SkillDock.tsx"
import {
  createSkillDraftAtom,
  detailKey,
  PLUGIN_ID,
  previewSkillAtom,
  promoteSkillDraftAtom,
  saveSkillAtom,
  skillDetailAtom,
  skillDraftAtom,
  skillsValueAtom,
  writeSkillDraftAtom,
} from "../data/atoms.ts"
import {
  draftOf,
  type EditorState,
  editorIssues,
  isDirty,
  isFilled,
  isPortable,
  type SectionId,
  STEP_IDS,
  STEPS,
  type StepId,
  sectionAnchor,
  sectionOfField,
  stateOfDetail,
  stateOfDraft,
  stateOfNew,
  stepOf,
} from "../model/editor.ts"
import { editorPath } from "../model/list.ts"

const LIST = pluginRoute(PLUGIN_ID)

const ICONS: Readonly<Record<SectionId, typeof Tag>> = {
  identity: Tag,
  invocation: MousePointerClick,
  instructions: ScrollText,
  execution: Cpu,
  tools: Wrench,
  activation: FileText,
  advanced: Settings2,
  files: Files,
}

/** What the save writes, read from the server as the form changes (debounced). */
const usePreview = (original: string | null, state: EditorState, initial: EditorState) => {
  const preview = useAtomSet(previewSkillAtom, { mode: "promiseExit" })
  const [result, setResult] = useState<{ text: string; hooksError: string | null } | null>(null)
  const draft = JSON.stringify(draftOf(state, initial))
  useEffect(() => {
    let live = true
    const timer = setTimeout(async () => {
      const exit = await preview({
        payload: { original, draft: JSON.parse(draft) as ReturnType<typeof draftOf> },
      })
      if (live && Exit.isSuccess(exit)) setResult(exit.value)
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [draft, original, preview])
  return result
}

/**
 * A draft open in the editor, autosaved and followed. While it is not made (`file` is `null`), the
 * first write makes it under its `id`, from the starting point `start`, and says it (`onMade`).
 */
interface DraftOpen {
  readonly id: string
  /** The draft as it stands on disk. */
  readonly file: DraftSkill | null
  readonly start: string | null
  /** What my last write left: the draft from now on, until the file says otherwise. */
  readonly onWritten: (file: DraftSkill) => void
  readonly onMade: () => void
}

interface EditorProps {
  readonly place: SkillPlace
  readonly placeName: string | null
  /** The skill as read, `undefined` for a new one. */
  readonly detail?: SkillDetail | undefined
  readonly initial: EditorState
  /** Above the form: where a new skill goes. */
  readonly top?: ReactNode
  /** Claude docked beside the form, tied to what it shows, opened unfolded (`?claude=1`). */
  readonly dock: DockSubject
  readonly claude: boolean
  /** The draft of a new skill, instead of a skill. */
  readonly draft?: DraftOpen | undefined
}

const Editor = ({
  place,
  placeName,
  detail,
  initial: opened,
  top,
  dock: subject,
  claude,
  draft,
}: EditorProps) => {
  const t = useT(SkillsMessages)
  const save = useAtomSet(saveSkillAtom, { mode: "promiseExit" })
  const promote = useAtomSet(promoteSkillDraftAtom, { mode: "promiseExit" })
  const writeDraft = useAtomSet(writeSkillDraftAtom, { mode: "promiseExit" })
  const createDraft = useAtomSet(createSkillDraftAtom, { mode: "promiseExit" })
  // The draft's digest my form stands on: what I read, then what I wrote.
  const [draftBase, setDraftBase] = useState(draft?.file?.digest ?? null)
  const [initial, setInitial] = useState(opened)
  const [state, setState] = useState(opened)
  const [base, setBase] = useState(detail)
  const [showAll, setShowAll] = useState(false)
  const [serverIssues, setServerIssues] = useState<ReadonlyArray<Issue>>([])
  const [failure, setFailure] = useState<ReactNode>(null)
  const [pending, setPending] = useState(false)
  // What I type in a skill of mine is not kept through a reload: only a draft finds its step again.
  const wizard = useWizard(STEP_IDS, draft === undefined ? null : `${PLUGIN_ID}.draft:${draft.id}`)
  /** Shows the step of `issue`, the focus in its field. */
  const reveal = (issue: Issue) => {
    const section = sectionOfField(issue.at)
    wizard.reveal(stepOf(section), `[data-field="${issue.at ?? ""}"]`, `#${sectionAnchor(section)}`)
  }
  const file = useOpenedFile(place, base?.summary.folder ?? "")
  const isNew = state.previous === null
  const dirty = isDirty(state, initial)

  // The file changed on disk: followed while nothing is typed, told about otherwise.
  const stale = detail !== undefined && base !== undefined && detail.digest !== base.digest
  useEffect(() => {
    if (!stale || dirty || detail === undefined) return
    const next = stateOfDetail(detail)
    setBase(detail)
    setInitial(next)
    setState(next)
  }, [stale, dirty, detail])

  // The draft written by Claude: followed while nothing is typed, told about otherwise.
  const draftFile = draft?.file ?? null
  const draftStale = draftFile !== null && draftFile.digest !== draftBase
  const takeDraft = useCallback((file: DraftSkill) => {
    const next = stateOfDraft(file)
    setDraftBase(file.digest)
    setInitial(next)
    setState(next)
  }, [])
  useEffect(() => {
    if (draftFile === null || !draftStale || dirty) return
    takeDraft(draftFile)
  }, [draftFile, draftStale, dirty, takeDraft])

  // A draft on disk is written as I type, a moment after: Claude reads what I wrote. A new one is
  // made by its first write, at once, under the id its page already has: there is one, whatever I
  // do meanwhile.
  const unmade = draft !== undefined && draft.file === null
  const [makeFailure, setMakeFailure] = useState<Text | null>(null)
  const makeFailureRef = useRef<Text | null>(null)
  const autosave = useAutosave({
    key: JSON.stringify(state),
    dirty: draft !== undefined && dirty && !draftStale && !pending,
    ...(unmade ? { delay: 0 } : {}),
    save: async () => {
      if (draft === undefined) return true
      const { id, file, start } = draft
      // Asked by a message to Claude or by "Create the skill", with nothing of mine to write.
      if (file !== null && !dirty) return true
      const written = state
      const sent = draftOf(written, initial)
      const write = async (over: DraftSkill, base: string | null): Promise<DraftSkill | null> => {
        const exit = await writeDraft({ payload: { id, draft: sent, base } })
        return Exit.isSuccess(exit) ? { ...over, digest: exit.value.digest } : null
      }
      const create = async (): Promise<DraftSkill | null> => {
        const exit = await createDraft({ payload: { id, place, start, draft: sent, author: null } })
        const failed = Exit.isFailure(exit) ? causeTextOf(exit.cause) : null
        makeFailureRef.current = failed
        setMakeFailure(failed)
        if (Exit.isFailure(exit)) return null
        // Made already by an answer that never came back: what I typed since is written over it.
        const made = stateOfDraft(exit.value)
        return JSON.stringify(draftOf(made, made)) === JSON.stringify(sent)
          ? exit.value
          : write(exit.value, exit.value.digest)
      }
      const now = file === null ? await create() : await write(file, draftBase)
      if (now === null) return false
      draft.onWritten(now)
      setDraftBase(now.digest)
      setInitial(written)
      if (file === null) draft.onMade()
      return true
    },
  })
  /** The draft on disk before something is done with it: `null`, or why it could not be made. */
  const { flush } = autosave
  const ensureMade = useCallback(
    async (): Promise<Text | null> =>
      (await flush())
        ? null
        : (makeFailureRef.current ?? SkillsMessages.text("draft.createFailed")),
    [flush],
  )
  const dock = useSkillDock(subject, claude, unmade ? ensureMade : undefined)

  // Closing the tab loses what is not on disk: the browser asks.
  const unwritten = (dirty && (draft === undefined || unmade)) || file.unsaved
  useEffect(() => {
    if (!unwritten) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unwritten])

  const preview = usePreview(draftFile?.text ?? base?.text ?? null, state, initial)
  const own = editorIssues(state, initial, place)
  const shown =
    showAll || !isNew
      ? [
          ...own,
          ...serverIssues.filter(
            (one) => !own.some((mine) => mine.code === one.code && mine.at === one.at),
          ),
        ]
      : own.filter((one) => one.at !== "description" && one.at !== "name")
  const byField = new Map<string, Array<Issue>>()
  for (const issue of shown) {
    const at = issue.at ?? "name"
    byField.set(at, [...(byField.get(at) ?? []), issue])
  }
  const set = (next: EditorState) => {
    setState(next)
    setServerIssues([])
    setFailure(null)
  }

  const submit = async () => {
    if (pending || (!dirty && !isNew)) return
    setPending(true)
    if (unmade) {
      const refusal = await ensureMade()
      if (refusal !== null) {
        setPending(false)
        setFailure(<TextView text={refusal} />)
        return
      }
    }
    const sent = draftOf(state, initial)
    if (file.opened !== null && file.unsaved && sent.folder !== state.previous) {
      // Its folder renamed, the editor opens again there: what I typed in this file would go.
      setPending(false)
      setFailure(t("files.saveFirst", { path: file.opened.path }))
      wizard.reveal(stepOf("files"), `#${sectionAnchor("files")} textarea`)
      return
    }
    const exit =
      draft !== undefined
        ? await promote({ payload: { id: draft.id, place, draft: sent } })
        : await save({
            payload: {
              place,
              previous: state.previous ?? sent.folder,
              draft: sent,
              base: base?.digest ?? "",
            },
          })
    setPending(false)
    if (Exit.isSuccess(exit) && draft !== undefined) {
      // Saved: the draft is a skill now, its author with it; its editor takes over.
      wizard.forget()
      navigate(pluginRoute(PLUGIN_ID, editorPath(exit.value.summary)), { replace: true })
      return
    }
    if (Exit.isSuccess(exit)) {
      const saved = exit.value
      setBase(saved)
      const next = stateOfDetail(saved)
      setInitial(next)
      setState(next)
      setShowAll(false)
      if (saved.summary.folder !== detail?.summary.folder) {
        navigate(pluginRoute(PLUGIN_ID, editorPath(saved.summary)), { replace: true })
      }
      return
    }
    const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
    setShowAll(true)
    if (error instanceof Refused && error.issues !== undefined && error.issues.length > 0) {
      setServerIssues(error.issues)
      const first = error.issues[0]
      if (first !== undefined) reveal(first)
    }
    setFailure(<TextView text={causeTextOf(exit.cause)} />)
  }
  const submitRef = useRef(submit)
  submitRef.current = submit
  useShortcut(
    {
      id: "skills.save",
      keys: ["mod+s"],
      scope: "editor",
      group: SkillsMessages.text("page.title"),
      label: SkillsMessages.text("editor.save"),
      run: () => void submitRef.current(),
    },
    [],
  )

  const props: SectionProps = { state, set, issues: byField }
  const filesShown = base?.files ?? draftFile?.files ?? filesOfStart(draft?.start ?? null)
  const countOf = (section: SectionId) =>
    shown.filter((issue) => sectionOfField(issue.at) === section).length
  const statusOf = (section: SectionId): FormSectionStatus => {
    const count = countOf(section)
    if (count > 0) return { issues: count }
    // What a new one lacks is not a problem yet: it is to fill in.
    if (own.some((issue) => sectionOfField(issue.at) === section)) return "pending"
    const filled =
      section === "files"
        ? filesShown.some((one) => one.path !== SKILL_FILE)
        : isFilled(state, section)
    if (filled) return "done"
    return section === "instructions" ? "pending" : "empty"
  }
  const body = (section: SectionId) => {
    switch (section) {
      case "identity":
        return <IdentitySection {...props} />
      case "invocation":
        return <InvocationSection {...props} />
      case "instructions":
        return <InstructionsSection {...props} />
      case "execution":
        return <ExecutionSection {...props} />
      case "tools":
        return <ToolsSection {...props} />
      case "activation":
        return <ActivationSection {...props} />
      case "advanced":
        return (
          <AdvancedSection
            {...props}
            unknown={base?.unknown ?? draftFile?.unknown ?? []}
            hooksError={preview?.hooksError ?? null}
          />
        )
      case "files":
        return base === undefined ? (
          <DraftFilesList files={filesShown} />
        ) : (
          <FilesSection file={file} files={filesShown} more={base.moreFiles} writable />
        )
    }
  }
  const name = (state.fields.name ?? "").trim()
  const title =
    draft !== undefined
      ? name === ""
        ? t("editor.newTitle")
        : `/${name}`
      : isNew
        ? t("editor.newTitle")
        : `/${base?.summary.command ?? name}`
  const portable = isPortable(state.fields)
  const written = (
    <PreviewCard title={t("editor.written")} icon={FileText}>
      <div className="flex flex-col gap-2" data-testid="written">
        <PromptBlock
          source={preview?.text ?? ""}
          placeholders={state.fields.arguments ?? []}
          placeholderSyntax="dollar"
          className="max-h-[28rem] overflow-auto"
        />
        {state.mode === "form" ? (
          <p className="text-[11px] text-tertiary" data-testid="portable">
            {portable ? t("editor.portable") : t("editor.claudeOnly")}
          </p>
        ) : null}
      </div>
    </PreviewCard>
  )
  const cardOf = (section: SectionId) => ({
    id: sectionAnchor(section),
    icon: ICONS[section],
    title: t(`section.${section}`),
    description: t(`section.${section}Description`),
    optional: section !== "identity" && section !== "instructions",
    status: statusOf(section),
    children: body(section),
  })
  const summaries = useStepSummaries(state)
  const steps = STEP_IDS.map((step) => ({
    id: step,
    title: t(`step.${step}`),
    description: t(`step.${step}Description`),
    summary: summaries[step],
    sections: STEPS[step].map(cardOf),
  }))
  const barWith = (moves: {
    readonly previous?: ReactNode
    readonly next?: ReactNode
    readonly acts: boolean
  }) => (
    <FormActionBar
      persistent
      width="full"
      dirty={dirty}
      pending={pending}
      error={failure}
      saveWhenClean={isNew}
      saveLabel={isNew ? t("editor.create") : t("editor.save")}
      issueCount={shown.length}
      onShowIssues={() => {
        setShowAll(true)
        const first = own[0]
        if (first !== undefined) reveal(first)
      }}
      closeHref={hrefOf(LIST)}
      previous={moves.previous}
      next={moves.next}
      showSave={moves.acts}
      onSave={() => void submit()}
      onDiscard={() => {
        setState(initial)
        setServerIssues([])
        setFailure(null)
      }}
    />
  )

  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          size="detail"
          sticky={false}
          breadcrumb={[{ label: t("page.title"), href: hrefOf(LIST) }]}
          description={
            base === undefined ? (
              <span title={draftFile?.path}>
                <DraftStatus
                  state={
                    unmade && (autosave.state === "idle" || (!dirty && autosave.state === "failed"))
                      ? "unborn"
                      : autosave.state
                  }
                />
              </span>
            ) : (
              <span className="font-mono text-[13px]">{base.summary.path}/SKILL.md</span>
            )
          }
          actions={
            base === undefined ? undefined : <MakeAgentButton skill={base.summary} labelled />
          }
        />
      }
    >
      <div className="flex flex-col gap-4">
        {top}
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
        {draftFile !== null && draftStale && dirty ? (
          <DraftConflictBanner
            onTakeTheirs={() => takeDraft(draftFile)}
            onKeepMine={() => setDraftBase(draftFile.digest)}
          />
        ) : null}
        {stale && dirty ? (
          <Banner
            tone="waiting"
            icon={History}
            actions={
              <Button
                variant="secondary"
                size="sm"
                icon={RotateCcw}
                onClick={() => {
                  if (detail === undefined) return
                  const next = stateOfDetail(detail)
                  setBase(detail)
                  setInitial(next)
                  setState(next)
                }}
              >
                {t("editor.reload")}
              </Button>
            }
          >
            {t("editor.stale")}
          </Banner>
        ) : null}
        {place._tag === "Workspace" ? (
          <Banner tone="info" icon={FolderGit2}>
            {t("editor.inRepository", { workspace: placeName ?? "" })}
          </Banner>
        ) : null}
        {base?.summary.linkTarget == null ? null : (
          <Banner tone="info" icon={Link2}>
            {t("editor.linked", { target: base.summary.linkTarget })}
          </Banner>
        )}
        {state.mode === "raw" ? (
          <Banner tone="danger" icon={TriangleAlert}>
            {t("editor.rawMode", { reason: base?.yamlError ?? draftFile?.yamlError ?? "" })}
          </Banner>
        ) : null}
        {state.mode === "raw" ? (
          // A header that does not read has no fields to go through: the file itself, whole.
          <EditorLayout responsive="container" aside={written}>
            <CodeEditor
              aria-label="SKILL.md"
              value={state.raw}
              onChange={(raw) => set({ ...state, raw })}
              placeholders={[]}
              placeholderSyntax="dollar"
              minLines={16}
              header={<EditorBar file="SKILL.md" />}
            />
            <FormSection {...cardOf("files")} variant="step" />
            {barWith({ acts: true })}
          </EditorLayout>
        ) : (
          <Wizard
            {...wizard}
            steps={steps}
            intent={isNew ? "create" : "edit"}
            responsive="container"
            aside={written}
            footer={barWith}
          />
        )}
      </div>
    </DockedPage>
  )
}

const Loading = () => {
  const t = useT(SkillsMessages)
  return (
    <Page
      header={
        <PageHeader title={t("editor.loading")} documentTitle={t("editor.loading")} size="detail" />
      }
    >
      <SkeletonText lines={6} />
    </Page>
  )
}

const NotFound = () => {
  const t = useT(SkillsMessages)
  return (
    <PageNotFound
      title={t("refused.notFound")}
      description={t("editor.notFoundDescription")}
      icon={FileQuestion}
      breadcrumb={[{ label: t("page.title"), href: hrefOf(LIST) }]}
      back={{ label: t("editor.back"), href: hrefOf(LIST) }}
    />
  )
}

/** A skill or a draft that could not be read: why. */
const Unreadable = ({ cause }: { readonly cause: ReactNode }) => {
  const t = useT(SkillsMessages)
  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          size="detail"
          breadcrumb={[{ label: t("page.title"), href: hrefOf(LIST) }]}
        />
      }
    >
      <ErrorState title={t("list.errorTitle")} message={cause} />
    </Page>
  )
}

/** What each step holds, in a few words, for the recap of the last one. */
const useStepSummaries = ({
  fields,
  body,
}: EditorState): Readonly<Partial<Record<StepId, string>>> => {
  const t = useT(SkillsMessages)
  const listed = (parts: ReadonlyArray<string | null>) =>
    parts.filter((part) => part !== null && part.trim() !== "").join(" · ")
  const tools = [...(fields.allowedTools ?? []), ...(fields.disallowedTools ?? [])]
  const name = (fields.name ?? "").trim()
  const execution = listed([
    fields.model,
    fields.effort,
    fields.context === "fork" ? t("details.fork") : null,
    tools.length === 0 ? null : t("recap.toolRules", { count: tools.length }),
    (fields.paths ?? []).join(", "),
  ])
  const advanced = listed([
    fields.hooks === null ? null : t("field.hooks"),
    fields.metadata === null ? null : t("field.metadata"),
    fields.license === null ? null : t("field.license"),
    fields.compatibility === null ? null : t("field.compatibility"),
  ])
  return {
    identity: listed([
      name === "" ? null : `/${name}`,
      t(`invocation.${invocationOf(fields)}.label`),
      fields.description,
    ]),
    instructions: body.trim().slice(0, 300),
    execution: execution === "" ? t("recap.asSession") : execution,
    advanced: advanced === "" ? t("recap.nothing") : advanced,
  }
}

/** A skill I can't edit here: everything shown, nothing editable, and why. */
const ReadOnlySkill = ({ detail }: { readonly detail: SkillDetail }) => {
  const t = useT(SkillsMessages)
  const file = useOpenedFile(detail.summary.place, detail.summary.folder)
  const title = `/${detail.summary.command}`
  return (
    <Page
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          size="detail"
          sticky={false}
          breadcrumb={[{ label: t("page.title"), href: hrefOf(LIST) }]}
          description={
            <span className="font-mono text-[13px]">{detail.summary.path}/SKILL.md</span>
          }
          actions={<MakeAgentButton skill={detail.summary} labelled />}
        />
      }
    >
      <div className="flex flex-col gap-4">
        <Banner tone="info" icon={Lock}>
          {detail.summary.readOnly === null ? (
            t("refused.readOnly")
          ) : (
            <TextView text={detail.summary.readOnly} />
          )}
        </Banner>
        <div className="overflow-hidden rounded-xl border border-subtle bg-raised">
          <EditorBar file="SKILL.md" />
          <PromptBlock
            source={detail.text}
            placeholders={detail.fields.arguments ?? []}
            placeholderSyntax="dollar"
            className="px-3.5 py-2.5"
          />
        </div>
        <FilesSection file={file} files={detail.files} more={detail.moreFiles} writable={false} />
      </div>
    </Page>
  )
}

/** The editor of the skill in `folder` of `place`, once read. */
const ExistingSkill = ({
  place,
  folder,
}: {
  readonly place: SkillPlace
  readonly folder: string
}) => {
  const atom = skillDetailAtom(detailKey(place, folder))
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const index = useAtomValue(skillsValueAtom)
  const summary = index?.skills.find((one) => samePlace(one.place, place) && one.folder === folder)
  // A change of its file on disk (the index follows them): read it again.
  const updatedAt = summary?.updatedAt ?? null
  const seen = useRef(updatedAt)
  useEffect(() => {
    if (seen.current === updatedAt) return
    seen.current = updatedAt
    refresh()
  }, [updatedAt, refresh])

  if (AsyncResult.isInitial(result)) return <Loading />
  if (AsyncResult.isFailure(result)) {
    const previous = Option.getOrUndefined(result.previousSuccess)
    if (previous === undefined) {
      const error = Option.getOrUndefined(Cause.findErrorOption(result.cause))
      if (error instanceof Refused) return <NotFound />
      return <Unreadable cause={<TextView text={causeTextOf(result.cause)} />} />
    }
  }
  const detail = AsyncResult.isSuccess(result)
    ? result.value
    : Option.getOrThrow(result.previousSuccess).value
  if (!detail.summary.writable) return <ReadOnlySkill detail={detail} />
  return <WritableSkill key={detailKey(place, folder)} place={place} detail={detail} />
}

/** A skill I may write: the form, and Claude docked beside it, writing in its folder. */
const WritableSkill = ({
  place,
  detail,
}: {
  readonly place: SkillPlace
  readonly detail: SkillDetail
}) => {
  const query = useQuery()
  return (
    <Editor
      place={place}
      placeName={detail.summary.placeName}
      detail={detail}
      initial={stateOfDetail(detail)}
      dock={{ place, folder: detail.summary.folder }}
      claude={query.get("claude") === "1"}
    />
  )
}

/** `#/p/skills/mine/*`: a skill of mine. */
export const MineSkillPage = ({ params }: PageProps) => {
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical("skill"),
      place: pageField.technical("mine"),
      skill: pageField.reference(params["*"] ?? null),
    },
  })
  return <ExistingSkill place={MINE} folder={params["*"] ?? ""} />
}

/** `#/p/skills/w/:workspace/*`: a workspace's skill. */
export const WorkspaceSkillPage = ({ params }: PageProps) => {
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical("skill"),
      place: pageField.technical("workspace"),
      workspace: pageField.technical(params.workspace ?? null),
      skill: pageField.reference(params["*"] ?? null),
    },
  })
  return (
    <ExistingSkill
      place={{ _tag: "Workspace", workspace: params.workspace ?? "" }}
      folder={params["*"] ?? ""}
    />
  )
}

/** `#/p/skills/plugin/:plugin/*`: a Claude Code plugin's skill, read-only. */
export const PluginSkillPage = ({ params }: PageProps) => {
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical("skill"),
      place: pageField.technical("plugin"),
      plugin: pageField.technical(params.plugin ?? null),
      skill: pageField.reference(params["*"] ?? null),
    },
  })
  return (
    <ExistingSkill
      place={{ _tag: "Plugin", plugin: params.plugin ?? "" }}
      folder={params["*"] ?? ""}
    />
  )
}

/** What a new skill starts from has no draft yet: the files its starting point brings. */
const filesOfStart = (start: string | null): ReadonlyArray<SkillFile> => [
  { path: SKILL_FILE, kind: "file", size: null, linkTarget: null },
  ...(startingPointOf(start ?? "")?.files ?? []).map(
    (one): SkillFile => ({ path: one.path, kind: "file", size: null, linkTarget: null }),
  ),
]

const DraftGone = () => {
  const t = useT(SkillsMessages)
  return (
    <PageNotFound
      title={t("draft.goneTitle")}
      description={t("draft.goneDescription")}
      icon={FileQuestion}
      breadcrumb={[{ label: t("page.title"), href: hrefOf(LIST) }]}
      back={{ label: t("editor.back"), href: hrefOf(LIST) }}
    />
  )
}

/** Where a draft goes: the place it was begun for, changed on demand before its first save. */
const PlacePicker = ({
  place,
  onChange,
}: {
  readonly place: SkillPlace
  readonly onChange: (place: SkillPlace) => void
}) => {
  const t = useT(SkillsMessages)
  const index = useAtomValue(skillsValueAtom)
  const places = index?.places ?? []
  const keyOf = (one: SkillPlace) => (one._tag === "Workspace" ? one.workspace : "mine")
  if (index !== null && places.length === 0) {
    return (
      <Banner tone="danger" icon={TriangleAlert}>
        {t("refused.noPlace")}
      </Banner>
    )
  }
  return (
    <div className="flex items-center gap-2 text-small text-secondary">
      <span aria-hidden>{t("editor.where")}</span>
      <Select
        aria-label={t("editor.where")}
        value={keyOf(place)}
        options={places.map((one) => ({
          value: keyOf(one.place),
          label: one.placeName ?? t("filter.mine"),
        }))}
        onChange={(value) =>
          onChange(value === "mine" ? MINE : { _tag: "Workspace", workspace: value })
        }
      />
    </div>
  )
}

/** The editor of a draft: the form follows its file, Claude docked beside it. */
const DraftEditor = ({
  opened,
  initial,
  draft,
  claude,
}: {
  /** The place it was begun for. */
  readonly opened: SkillPlace
  readonly initial: EditorState
  readonly draft: DraftOpen
  readonly claude: boolean
}) => {
  const index = useAtomValue(skillsValueAtom)
  const [place, setPlace] = useState<SkillPlace>(opened)
  const placeName = index?.places.find((one) => samePlace(one.place, place))?.placeName ?? null
  return (
    <Editor
      place={place}
      placeName={placeName}
      initial={initial}
      dock={{ draft: draft.id }}
      claude={claude}
      draft={draft}
      top={<PlacePicker place={place} onChange={setPlace} />}
    />
  )
}

/** Nothing is followed while the draft is not on disk yet. */
const notMade: Atom.Atom<AsyncResult.AsyncResult<SkillDraftState, unknown>> = Atom.make(
  AsyncResult.initial<SkillDraftState, unknown>(),
)

/** The form a new skill starts with: its starting point's, or empty. */
const stateOfStart = (start: string | null): EditorState => {
  const point = start === null ? undefined : startingPointOf(start)
  if (point === undefined) return stateOfNew(NO_FIELDS, "")
  const begun = startOf(point, "my-skill")
  return stateOfNew(begun.fields, begun.body)
}

/**
 * `/p/skills/new` (`?workspace=<id>`, `?start=<id>`, `?claude=1`) and `/p/skills/d/:id`: the editor
 * of a draft, Claude docked beside it writing its folder; what I type is written there too, and
 * "Create the skill" moves it where it goes. "New skill" writes nothing as it opens: my first
 * change, or my first message to Claude, makes the draft, which then has its own address.
 */
export const SkillDraftPage = ({ params }: PageProps) => {
  const claude = useQuery().get("claude") === "1"
  const { id, start, onMade } = useDraftPage(params.id ?? null, (one) =>
    pluginRoute(PLUGIN_ID, `/d/${one}${claude ? "?claude=1" : ""}`),
  )
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields:
      start === null
        ? { page: pageField.technical("skill.draft"), draft: pageField.technical(id) }
        : { page: pageField.technical("skill.new") },
  })
  const result = useAtomValue(start === null ? skillDraftAtom(id) : notMade)
  // What my last write left, until the file says it (or something newer).
  const [written, setWritten] = useState<{
    readonly file: DraftSkill
    readonly before: string | null
  } | null>(null)
  const mine = written !== null && written.file.id === id ? written : null
  const watched = AsyncResult.isSuccess(result) ? result.value : null
  const savedAs = watched?._tag === "Gone" ? watched.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(savedAs, { replace: true })
  }, [savedAs])
  if (watched?._tag === "Gone") return savedAs === null ? <DraftGone /> : <Loading />
  const followed = watched?.draft ?? null
  if (followed === null && mine === null && start === null) {
    if (AsyncResult.isInitial(result)) return <Loading />
    const refused =
      AsyncResult.isFailure(result) &&
      Option.getOrUndefined(Cause.findErrorOption(result.cause)) instanceof Refused
    // A draft that does not exist is refused; any other failure says why.
    return refused ? (
      <DraftGone />
    ) : (
      <Unreadable
        cause={AsyncResult.isFailure(result) ? <TextView text={causeTextOf(result.cause)} /> : null}
      />
    )
  }
  // My own write echoing back is no change of Claude's: the form keeps what I type.
  const file =
    mine !== null && (followed === null || followed.digest === mine.before) ? mine.file : followed
  const workspace = start?.get("workspace") ?? null
  const from = start?.get("start") ?? null
  return (
    <DraftEditor
      key={id}
      opened={file?.place ?? (workspace === null ? MINE : { _tag: "Workspace", workspace })}
      initial={file === null ? stateOfStart(from) : stateOfDraft(file)}
      claude={claude}
      draft={{
        id,
        file,
        start: file?.start ?? from,
        onWritten: (next) => setWritten({ file: next, before: followed?.digest ?? null }),
        onMade,
      }}
    />
  )
}
