import { type Issue, isTextKey, pageField, Refused, type Text } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Breadcrumb,
  Button,
  Chip,
  ErrorState,
  IconButton,
  Menu,
  type MenuEntry,
  Page,
  PageNotFound,
  Tabs,
  Tooltip,
  type TsDiagnostic,
  type TsEditorCommand,
  type TsEditorHandle,
  useDocumentTitle,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  navigate,
  type PageProps,
  useHost,
  useLaunch,
  usePageContext,
  useQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  ArrowLeftRight,
  ChevronDown,
  CodeXml,
  Copy,
  Ellipsis,
  FileQuestion,
  FlaskConical,
  History,
  Play,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Tag,
  TriangleAlert,
  Zap,
} from "lucide-react"
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react"
import { ScriptMessages } from "../../messages.ts"
import { writesIssues } from "../../shared/issues.ts"
import { declaredWritesOf, type ScriptSource, type ScriptTypes } from "../../shared/rpcs.ts"
import { SCRIPT_KIND, SCRIPT_PROGRAM, type ScriptInfo } from "../../shared/script.ts"
import { isStarter, SCRIPT_STARTERS } from "../../shared/starters.ts"
import { CodeWorkbench } from "../components/editor/CodeWorkbench.tsx"
import { ConflictBanner } from "../components/editor/ConflictBanner.tsx"
import { IdentityPane, RunPane } from "../components/editor/IdentityPane.tsx"
import { IoPane } from "../components/editor/IoPane.tsx"
import { LaunchPane } from "../components/editor/LaunchPane.tsx"
import { NameDialog } from "../components/editor/NameDialog.tsx"
import { SaveApprovalNote, useSaveApproval } from "../components/editor/SaveApprovalNote.tsx"
import { IssueLines, type PaneProps } from "../components/editor/shared.tsx"
import { WritesPane } from "../components/editor/WritesPane.tsx"
import {
  functionsAtom,
  issuesContextAtom,
  PLUGIN_ID,
  savedScriptAtom,
  saveScriptAtom,
  scriptSourceAtom,
  scriptsAtom,
  scriptTypesAtom,
  testScriptAtom,
  unsavedBufferAtom,
} from "../data/scripts.ts"
import {
  type BufferEvent,
  type BufferState,
  type Disk,
  diskOf,
  initialBuffer,
  isDirty,
  reduceBuffer,
} from "../model/buffer.ts"
import {
  draftIssues,
  hasShapeIssues,
  issueShows,
  issuesAt,
  launchIssuesOf,
  newDraft,
  unplacedIssues,
} from "../model/draft.ts"
import {
  changedField,
  firstSectionWith,
  isUnknown,
  NAMED_LATER,
  type Naming,
  PLACED,
  SECTION_FIELDS,
  type Section,
  withNaming,
} from "../model/editor.ts"
import { editorRoute, listRoute, newRoute } from "../routes.ts"

const CHANGED_ON_DISK = `${ScriptMessages.namespace}.refused.changedOnDisk`

/** Whether `text` says the folder changed since the editor read it. */
const isChangedOnDisk = (text: Text): boolean => isTextKey(text) && text.key === CHANGED_ON_DISK

/** The issues a refusal carries, by field. */
const refusedIssues = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<Issue> => {
  if (Exit.isSuccess(exit)) return []
  const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
  return error instanceof Refused ? (error.issues ?? []) : []
}

/** Why `exit` failed, as a Text. */
const failureOf = (exit: Exit.Exit<unknown, unknown>): Text =>
  Exit.isFailure(exit) ? causeTextOf(exit.cause) : { literal: "" }

/**
 * The folder of a saved script, from the file of its `Input` in `.types`: the scripts' folder is
 * the parent of `.types`.
 */
const folderOf = (types: ScriptTypes | null, name: string): string | null => {
  const input = types?.files.find((file) => file.path.endsWith("input.d.ts"))
  if (input === undefined) return null
  const typesFolder = input.path.slice(0, input.path.lastIndexOf("/"))
  return `${typesFolder.slice(0, typesFolder.lastIndexOf("/"))}/${name}`
}

/** The program's name for the language service: one model per script, never on disk. */
const programPath = (name: string | null) => `/daive/scripts/${name ?? ".new"}/${SCRIPT_PROGRAM}`

// ——— The page ———

/**
 * `/p/scripts/new` (`?starter=<id>`, `?from=<name>`) and `/p/scripts/s/:name`: a script's
 * `script.json` and `script.ts`, the code in Monaco with the modules' completion and the
 * functions beside it, the guided form in tabs. A saved script is followed live: a change on disk
 * under my changes asks me whose version to keep. A new script is named at its first save.
 */
export const ScriptEditorPage = ({ params }: PageProps) => {
  const query = useQuery()
  const name = params.name
  if (name !== undefined) return <SavedScript key={name} name={name} />
  const from = query.get("from")
  const starter = query.get("starter") ?? undefined
  if (from !== null) return <CopyOf key={`from:${from}`} from={from} />
  return (
    <Editor
      key={`new:${starter ?? ""}`}
      initial={{ digest: "", draft: newDraft(starter) }}
      savedName={null}
      info={undefined}
      reload={undefined}
    />
  )
}

/** The breadcrumb back to my scripts. */
const useBreadcrumb = () => {
  const t = useT(ScriptMessages)
  return [{ label: t("page.title"), href: hrefOf(listRoute()) }]
}

/** The editor's frame while there is nothing to edit yet: its bar, the code's lines. */
const EditorSkeleton = ({ title }: { readonly title: string }) => {
  const t = useT(ScriptMessages)
  useDocumentTitle(title)
  return (
    <Page width="fill">
      <div className="flex min-h-0 flex-1 flex-col" aria-busy role="status" aria-label={title}>
        <EditorBar
          title={<span className="text-tertiary">{title}</span>}
          status={null}
          actions={null}
        />
        <div className="flex h-10 shrink-0 items-center gap-6 border-b border-subtle px-4">
          {[
            t("editor.code"),
            t("editor.identity"),
            t("editor.inputsAndOutputs"),
            t("editor.launchSection"),
            t("editor.writes"),
          ].map((label) => (
            <span key={label} className="text-body text-disabled">
              {label}
            </span>
          ))}
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 px-4 py-3">
          {["w-1/3", "w-1/2", "w-2/5", "w-3/5", "w-1/4", "w-1/2"].map((width, index) => (
            <span key={index} className={`h-3 animate-pulse rounded-sm bg-default ${width}`} />
          ))}
        </div>
      </div>
    </Page>
  )
}

/** The editor's frame around an error that can be tried again. */
const EditorFailure = ({
  barTitle,
  message,
  onRetry,
}: {
  readonly barTitle: string
  readonly message: Text
  readonly onRetry: () => void
}) => {
  const t = useT(ScriptMessages)
  useDocumentTitle(barTitle)
  return (
    <Page width="fill">
      <div className="flex min-h-0 flex-1 flex-col">
        <EditorBar title={barTitle} status={null} actions={null} />
        <div className="p-6">
          <ErrorState
            title={t("editor.loadFailed")}
            message={<TextView text={message} />}
            onRetry={onRetry}
          />
        </div>
      </div>
    </Page>
  )
}

const NotFound = ({ name }: { readonly name: string }) => {
  const t = useT(ScriptMessages)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("editor"), state: pageField.technical("notFound") },
  })
  return (
    <PageNotFound
      title={t("editor.notFoundTitle")}
      description={t("editor.notFoundDescription", { name })}
      icon={FileQuestion}
      breadcrumb={useBreadcrumb()}
      back={{ label: t("editor.backToScripts"), href: hrefOf(listRoute()) }}
    />
  )
}

type SourceState =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Failed"; readonly message: Text }
  | { readonly _tag: "Loaded"; readonly source: ScriptSource }

/** The source of the script `name`, read once (and again on `retry`). */
const useSource = (name: string) => {
  const read = useAtomSet(scriptSourceAtom, { mode: "promiseExit" })
  const [state, setState] = useState<SourceState>({ _tag: "Loading" })
  const load = useCallback(() => {
    setState({ _tag: "Loading" })
    void read({ payload: { name } }).then((exit) =>
      setState(
        Exit.isSuccess(exit)
          ? { _tag: "Loaded", source: exit.value }
          : { _tag: "Failed", message: failureOf(exit) },
      ),
    )
  }, [name, read])
  useEffect(load, [load])
  return { state, retry: load, read }
}

/** `/s/:name`: the script, read, then its editor; not found or unreadable, why. */
const SavedScript = ({ name }: { readonly name: string }) => {
  const { state, retry, read } = useSource(name)
  const scripts = useAtomValue(scriptsAtom)
  const info: ScriptInfo | undefined = AsyncResult.isSuccess(scripts)
    ? scripts.value.find((one) => one.name === name)
    : undefined
  const reload = useCallback(async (): Promise<Disk | null> => {
    const exit = await read({ payload: { name } })
    return Exit.isSuccess(exit) ? diskOf(exit.value) : null
  }, [read, name])
  if (state._tag === "Loading") return <EditorSkeleton title={name} />
  if (state._tag === "Failed") {
    if (isUnknown(state.message)) return <NotFound name={name} />
    return <EditorFailure barTitle={name} message={state.message} onRetry={retry} />
  }
  return (
    <Editor
      initial={diskOf(state.source)}
      savedName={name}
      info={info}
      gone={AsyncResult.isSuccess(scripts) && info === undefined}
      reload={reload}
    />
  )
}

/** `/new?from=<name>`: a copy of the script `from`, to name at its first save. */
const CopyOf = ({ from }: { readonly from: string }) => {
  const t = useT(ScriptMessages)
  const { state, retry } = useSource(from)
  if (state._tag === "Loading") return <EditorSkeleton title={t("editor.newTitle")} />
  if (state._tag === "Failed") {
    if (isUnknown(state.message)) return <NotFound name={from} />
    return <EditorFailure barTitle={t("editor.newTitle")} message={state.message} onRetry={retry} />
  }
  const { file, code } = state.source
  return (
    <Editor
      initial={{ digest: "", draft: { name: "", file, code } }}
      savedName={null}
      info={undefined}
      reload={undefined}
    />
  )
}

// ——— The editor ———

interface EditorProps {
  /** What the editor starts from: the script as read, or a new one (no digest). */
  readonly initial: Disk
  /** The script's name on disk; `null` for a new script. */
  readonly savedName: string | null
  /** The script as the list reads it, followed live. */
  readonly info: ScriptInfo | undefined
  /** Its folder was deleted while I edit it. */
  readonly gone?: boolean
  /** Reads the script again, as it is on disk now. */
  readonly reload: (() => Promise<Disk | null>) | undefined
}

/** The buffer of the editor of a saved script, kept while it holds what I did not save. */
const keptBufferAtom = (savedName: string | null) =>
  savedName === null ? noKeptBuffer : unsavedBufferAtom(savedName)
const noKeptBuffer = Atom.make<BufferState | null>(null)

const Editor = ({ initial, savedName, info, gone = false, reload }: EditorProps) => {
  const t = useT(ScriptMessages)
  const text = useText()
  const host = useHost()
  const launch = useLaunch()
  const isNew = savedName === null

  // The buffer, against the folder as it is read.
  // What I did not save when I left this script's editor is taken up again, against the folder
  // as it was read now: a change on disk since is a conflict for me to settle.
  const [kept, keep] = useAtom(keptBufferAtom(savedName))
  const [state, dispatch] = useReducer(reduceBuffer, initial, (disk) =>
    kept === null ? initialBuffer(disk) : reduceBuffer(kept, { _tag: "Disk", disk }),
  )
  const stateRef = useRef<BufferState>(state)
  stateRef.current = state
  const buffer = state.buffer
  const dirty = isDirty(state)
  useEffect(() => {
    if (savedName !== null) keep(dirty ? state : null)
  }, [savedName, dirty, state, keep])

  // The folder changed on disk (an editor, `git pull`, another tab): read it again, and again
  // while the list says newer than what was read; a read that brings nothing new stops.
  const reading = useRef(false)
  const followed = info?.digest
  const followedRef = useRef(followed)
  followedRef.current = followed
  useEffect(() => {
    if (reload === undefined || followed === undefined || reading.current) return
    const step = (last: string) => {
      if (followedRef.current === undefined || followedRef.current === last) {
        reading.current = false
        return
      }
      reading.current = true
      void reload().then((disk) => {
        if (disk === null || disk.digest === last) {
          reading.current = false
          return
        }
        dispatch({ _tag: "Disk", disk })
        step(disk.digest)
      })
    }
    step(stateRef.current.disk.digest)
  }, [followed, reload])

  const scripts = useAtomValue(scriptsAtom)
  const taken = useMemo(
    () => new Set(AsyncResult.isSuccess(scripts) ? scripts.value.map((one) => one.name) : []),
    [scripts],
  )

  // Its issues, as the server would find them; a new script's name and description come at its
  // naming. The core's checks as a launchable, and its declared writes against the functions of
  // now, are shown, but they do not hold a save.
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())
  const [attempted, setAttempted] = useState(false)
  const [serverIssues, setServerIssues] = useState<ReadonlyArray<Issue>>([])
  const namedLater = useCallback(
    (issue: Issue) => !isNew || issue.at === undefined || !NAMED_LATER.has(issue.at),
    [isNew],
  )
  const localIssues = useMemo(() => draftIssues(buffer).filter(namedLater), [buffer, namedLater])
  const issuesContext = useAtomValue(issuesContextAtom)
  const functions = useAtomValue(functionsAtom)
  const launchIssues = useMemo(
    () => [
      ...(AsyncResult.isSuccess(issuesContext)
        ? launchIssuesOf(buffer, issuesContext.value).filter(namedLater)
        : []),
      ...(AsyncResult.isSuccess(functions) ? writesIssues(buffer.file, functions.value) : []),
    ],
    [buffer, issuesContext, functions, namedLater],
  )
  const diskIssues = !dirty && info !== undefined ? info.issues : []
  const shown = useMemo(() => {
    const seen = new Set<string>()
    return [...localIssues, ...serverIssues, ...launchIssues, ...diskIssues].filter((issue) => {
      const id = `${issue.at}|${issue.code}`
      if (seen.has(id)) return false
      seen.add(id)
      return issueShows(issue, { attempted, dirty, saved: !isNew, touched })
    })
  }, [localIssues, serverIssues, launchIssues, diskIssues, attempted, dirty, isNew, touched])

  const change: PaneProps["change"] = useCallback((update) => {
    const current = stateRef.current.buffer
    const at = changedField(current, update(current))
    if (at !== null) setTouched((held) => (held.has(at) ? held : new Set([...held, at])))
    dispatch({ _tag: "Edit", update })
    setServerIssues([])
  }, [])
  const onCode = useCallback((code: string) => {
    dispatch({
      _tag: "Edit",
      update: (draft) => (draft.code === code ? draft : { ...draft, code }),
    })
  }, [])
  const errorAt = useCallback(
    (at: string): ReactNode => {
      const here = issuesAt(shown, at)
      return here.length === 0 ? undefined : <IssueLines issues={here} />
    },
    [shown],
  )
  const settle = useCallback((event: BufferEvent) => dispatch(event), [])

  // Closing the tab loses what is not saved: the browser asks.
  const leaving = useRef(false)
  useEffect(() => {
    if (!dirty) return
    const warn = (unload: BeforeUnloadEvent) => {
      if (!leaving.current) unload.preventDefault()
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  // "Save": a saved script at once; a new one through its naming dialog.
  const save = useAtomSet(saveScriptAtom, { mode: "promiseExit" })
  const markSaved = useAtomSet(savedScriptAtom)
  const [naming, setNaming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [stale, setStale] = useState(false)
  const [section, setSection] = useState<Section>("code")
  const showFirstIssue = (issues: ReadonlyArray<Issue>) => {
    const first = firstSectionWith((at) => issuesAt(issues, at).length > 0)
    if (first !== undefined) setSection(first)
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus(),
    )
  }
  const submit = async (
    options: { named?: Naming; force?: boolean } = {},
  ): Promise<Text | null> => {
    const { named, force = false } = options
    const current = stateRef.current.buffer
    setAttempted(true)
    if (hasShapeIssues(current) || localIssues.length > 0) {
      setNaming(false)
      showFirstIssue(localIssues)
      return null
    }
    if (isNew && named === undefined) {
      setNaming(true)
      return null
    }
    setSaving(true)
    const file = named === undefined ? current.file : withNaming(current.file, named)
    const name = named?.name ?? current.name
    const exit = await save({
      payload: {
        previous: savedName,
        name,
        file,
        code: current.code,
        base: isNew ? null : stateRef.current.base.digest,
        force,
      },
    })
    setSaving(false)
    if (Exit.isSuccess(exit)) {
      const saved = exit.value
      dispatch({ _tag: "Wrote", digest: saved.digest, draft: { ...current, name, file } })
      setServerIssues([])
      setAttempted(false)
      setTouched(new Set())
      setNaming(false)
      setStale(false)
      markSaved({ name: saved.name, at: Date.now() })
      host.toast({
        tone: "success",
        title: ScriptMessages.text("editor.saved", { name: saved.name }),
      })
      if (saved.name !== savedName) {
        leaving.current = true
        navigate(editorRoute(saved.name), { replace: true })
      }
      return null
    }
    const issues = refusedIssues(exit)
    setServerIssues(issues)
    const message = failureOf(exit)
    if (named === undefined) {
      if (isChangedOnDisk(message)) setStale(true)
      else if (issues.length > 0) showFirstIssue(issues)
      else host.toast({ tone: "danger", title: message })
    }
    return message
  }
  const saveRef = useRef(submit)
  saveRef.current = submit

  // "Test": what the editor shows, saved or not, copied and offered to the launch dialog. Its
  // problems are shown as a save's.
  const makeTest = useAtomSet(testScriptAtom, { mode: "promiseExit" })
  const [testing, setTesting] = useState(false)
  const test = async () => {
    if (savedName === null) return
    const current = stateRef.current.buffer
    setAttempted(true)
    if (hasShapeIssues(current) || localIssues.length > 0) {
      showFirstIssue(localIssues)
      return
    }
    setTesting(true)
    const exit = await makeTest({
      payload: { script: savedName, draft: null, file: current.file, code: current.code },
    })
    setTesting(false)
    if (Exit.isSuccess(exit)) {
      launch({ targets: [], subject: exit.value.subject })
      return
    }
    const issues = refusedIssues(exit)
    setServerIssues(issues)
    if (issues.length > 0) showFirstIssue(issues)
    host.toast({ tone: "danger", title: failureOf(exit) })
  }

  // Reads the folder again and takes it, over my changes.
  const takeDisk = async () => {
    if (reload === undefined) return
    const disk = await reload()
    if (disk === null) return
    dispatch({ _tag: "Disk", disk })
    dispatch({ _tag: "TakeTheirs" })
    setStale(false)
    setServerIssues([])
    setTouched(new Set())
    setAttempted(false)
  }

  // The code's TypeScript.
  const types = useAtomValue(scriptTypesAtom(savedName))
  const typesValue = AsyncResult.isSuccess(types) ? types.value : null
  const [diagnostics, setDiagnostics] = useState<ReadonlyArray<TsDiagnostic> | null>(null)
  const errors =
    typesValue === null ? 0 : (diagnostics ?? []).filter((one) => one.severity === "error").length
  const editor = useRef<TsEditorHandle | null>(null)
  const commands: ReadonlyArray<TsEditorCommand> = useMemo(
    () => [{ keys: "Mod+S", run: () => void saveRef.current() }],
    [],
  )
  // The key, where the caret is not in the code (Monaco answers it there).
  useShortcut(
    {
      id: `${PLUGIN_ID}.editor.save`,
      keys: ["mod+s"],
      scope: "editor",
      group: ScriptMessages.text("editor.shortcutsGroup"),
      label: ScriptMessages.text("editor.shortcutSave"),
      run: () => void saveRef.current(),
    },
    [],
  )

  const title = buffer.file.title?.trim() || savedName || t("editor.newTitle")
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical(isNew ? "new" : "editor"),
      ...(savedName === null ? {} : { script: pageField.reference(savedName) }),
      section: pageField.technical(section),
      state: pageField.technical(isNew ? "new" : dirty ? "modified" : "saved"),
    },
  })
  useDocumentTitle(dirty && !isNew ? `● ${title}` : title)

  const sectionCount = (one: Section) =>
    SECTION_FIELDS[one].reduce((n, at) => n + issuesAt(shown, at).length, 0)
  const unplaced = unplacedIssues(shown, PLACED)
  const canLaunch = !isNew && !dirty && info !== undefined && info.issues.length === 0
  const folder = savedName === null ? null : folderOf(typesValue, savedName)

  const menu: ReadonlyArray<MenuEntry> = [
    {
      key: "discard",
      label: t("editor.discardChanges"),
      icon: RotateCcw,
      disabled: !dirty || isNew,
      onSelect: () => {
        dispatch({ _tag: "Discard" })
        setTouched(new Set())
        setAttempted(false)
        setServerIssues([])
        setStale(false)
      },
    },
    ...(folder === null
      ? []
      : [
          {
            key: "path",
            label: t("editor.copyPath"),
            icon: Copy,
            onSelect: () => {
              void navigator.clipboard
                ?.writeText(folder)
                .then(() =>
                  host.toast({ tone: "success", title: ScriptMessages.text("editor.pathCopied") }),
                )
            },
          },
        ]),
    ...(savedName === null
      ? []
      : [
          {
            key: "duplicate",
            label: t("menu.duplicate"),
            icon: Copy,
            href: hrefOf(newRoute({ from: savedName })),
          },
        ]),
  ]

  // What a save approves, as the folder is on disk: one I did not approve as it is (Claude, a
  // `git pull`, another editor changed it) is saved, and so approved, with nothing edited.
  const approval = useSaveApproval(savedName, info?.digest)
  const unapproved =
    !isNew && AsyncResult.isSuccess(approval.result) && !approval.result.value.approved
  const declaredWrites = useMemo(
    () => declaredWritesOf(buffer.file, AsyncResult.isSuccess(functions) ? functions.value : []),
    [buffer.file, functions],
  )

  const status = isNew ? null : dirty ? (
    <Chip dot="waiting">{t("editor.stateModified")}</Chip>
  ) : unapproved ? (
    <Chip dot="waiting">{t("editor.stateNotApproved")}</Chip>
  ) : (
    <Chip dot="success">{t("editor.stateSaved")}</Chip>
  )

  const actions = (
    <>
      {savedName === null ? null : (
        <Tooltip content={t("editor.testHelp")}>
          <Button
            variant="ghost"
            size="sm"
            icon={FlaskConical}
            pending={testing}
            onClick={() => void test()}
          >
            {t("editor.test")}
          </Button>
        </Tooltip>
      )}
      {isNew ? null : (
        <Button
          variant="secondary"
          size="sm"
          icon={Play}
          disabledReason={canLaunch ? undefined : t("editor.launchNeedsSave")}
          onClick={() =>
            savedName === null
              ? undefined
              : launch({ targets: [], subject: { kind: SCRIPT_KIND, name: savedName } })
          }
        >
          {t("menu.launch")}
        </Button>
      )}
      {savedName === null || info === undefined ? null : (
        <SaveApprovalNote
          result={approval.result}
          refresh={approval.refresh}
          writes={declaredWrites}
        />
      )}
      <Button
        variant="primary"
        size="sm"
        icon={Save}
        shortcut="Mod+S"
        pending={saving && !naming}
        disabled={!isNew && !dirty && !unapproved}
        onClick={() => void submit()}
      >
        {isNew ? t("editor.create") : t("editor.save")}
      </Button>
      <Menu
        aria-label={t("editor.moreActions")}
        align="end"
        items={menu}
        trigger={<IconButton icon={Ellipsis} size="sm" label={t("editor.moreActions")} />}
      />
    </>
  )

  // A new script whose code is still a starter: another starter replaces it, nothing lost.
  const starters =
    isNew && isStarter(buffer.code) ? (
      <Menu
        aria-label={t("starter.title")}
        align="end"
        items={SCRIPT_STARTERS.map((starter) => ({
          key: starter.id,
          label: text(starter.title),
          description: text(starter.description),
          onSelect: () => onCode(starter.code),
        }))}
        trigger={
          <Button variant="ghost" size="sm" iconEnd={ChevronDown}>
            {t("starter.title")}
          </Button>
        }
      />
    ) : null

  const notices = (
    <>
      {gone ? (
        <Banner
          tone="danger"
          icon={TriangleAlert}
          actions={
            <Button variant="secondary" size="sm" href={hrefOf(listRoute())}>
              {t("editor.backToScripts")}
            </Button>
          }
        >
          {t("editor.scriptGone")}
        </Banner>
      ) : null}
      {state.conflict === null ? null : (
        <ConflictBanner
          mine={buffer}
          theirs={state.conflict.draft}
          onTakeTheirs={() => {
            settle({ _tag: "TakeTheirs" })
            setStale(false)
          }}
          onKeepMine={() => {
            settle({ _tag: "KeepMine" })
            setStale(false)
          }}
        />
      )}
      {stale && state.conflict === null ? (
        <Banner
          tone="waiting"
          icon={History}
          actions={
            <>
              <Button
                variant="secondary"
                size="sm"
                icon={RotateCcw}
                onClick={() => void takeDisk()}
              >
                {t("editor.reload")}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void submit({ force: true })}>
                {t("editor.saveAnyway")}
              </Button>
            </>
          }
        >
          {t("refused.changedOnDisk")}
        </Banner>
      ) : null}
      {unplaced.length > 0 ? (
        <Banner tone="danger" icon={TriangleAlert}>
          <span className="font-medium">{t("editor.issuesTitle")}</span>
          <IssueLines issues={unplaced} />
        </Banner>
      ) : null}
    </>
  )
  const hasNotices = gone || state.conflict !== null || stale || unplaced.length > 0

  const panes: PaneProps = { draft: buffer, change, errorAt }

  const code = (
    <CodeWorkbench
      draft={buffer}
      onCode={onCode}
      path={programPath(savedName)}
      types={typesValue}
      typesFailed={AsyncResult.isFailure(types)}
      diagnostics={typesValue === null ? null : diagnostics}
      onDiagnostics={setDiagnostics}
      commands={commands}
      dirty={dirty}
      editor={editor}
      tools={starters}
    />
  )

  const formPanel = (one: Exclude<Section, "code">) => {
    const heading: Record<typeof one, { title: string; description: string; icon: typeof Tag }> = {
      identity: {
        title: t("editor.identity"),
        description: t("editor.identityDescription"),
        icon: Tag,
      },
      io: {
        title: t("editor.inputsAndOutputs"),
        description: t("editor.ioDescription"),
        icon: ArrowLeftRight,
      },
      launch: {
        title: t("editor.launchesFromTitle"),
        description: t("editor.launchesFromHelp"),
        icon: Zap,
      },
      writes: {
        title: t("editor.writes"),
        description: t("editor.writesDescription"),
        icon: ShieldCheck,
      },
    }
    const { title: sectionTitle, description, icon } = heading[one]
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 pt-6 pb-16">
          <SectionHeading title={sectionTitle} description={description} icon={icon} />
          {one === "identity" ? (
            <>
              {savedName !== null && buffer.name !== savedName ? (
                <Banner tone="info">
                  <span className="flex flex-col gap-1">
                    <span>{t("editor.renameNote")}</span>
                    <span className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] text-primary">
                      <code className="rounded-sm bg-sunken px-1">scripts/{savedName}/</code>
                      <span aria-hidden className="text-tertiary">
                        →
                      </span>
                      <code className="rounded-sm bg-sunken px-1">scripts/{buffer.name}/</code>
                    </span>
                  </span>
                </Banner>
              ) : null}
              <IdentityPane {...panes} showName={!isNew} />
              <div className="flex flex-col gap-5 border-t border-subtle pt-6">
                <SectionHeading
                  title={t("editor.runSection")}
                  description={t("editor.runDescription")}
                  icon={Settings2}
                />
                <RunPane {...panes} />
                <HowItRuns />
              </div>
            </>
          ) : one === "io" ? (
            <IoPane {...panes} />
          ) : one === "writes" ? (
            <WritesPane {...panes} />
          ) : (
            <LaunchPane {...panes} />
          )}
        </div>
      </div>
    )
  }

  const tabs = [
    {
      value: "code",
      label: t("editor.code"),
      icon: CodeXml,
      badge:
        errors > 0 ? (
          <span className="rounded-full bg-danger-soft px-1.5 text-caption font-medium text-danger tabular-nums">
            {t("editor.diagnosticsErrors", { count: errors })}
          </span>
        ) : undefined,
    },
    { value: "identity", label: t("editor.identity"), icon: Tag },
    { value: "io", label: t("editor.inputsAndOutputs"), icon: ArrowLeftRight },
    { value: "launch", label: t("editor.launchSection"), icon: Zap },
    { value: "writes", label: t("editor.writes"), icon: ShieldCheck },
  ].map((item) => {
    const count = item.value === "code" ? 0 : sectionCount(item.value as Section)
    return count === 0
      ? item
      : {
          ...item,
          badge: (
            <span className="flex items-center gap-0.5 rounded-full bg-danger-soft px-1.5 text-caption font-medium text-danger tabular-nums">
              <TriangleAlert aria-hidden className="size-3" />
              {count}
              <span className="sr-only">{t("list.issues", { count })}</span>
            </span>
          ),
        }
  })

  return (
    <Page width="fill">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <EditorBar title={title} status={status} actions={actions} />
        <div className="flex shrink-0 items-end gap-4 border-b border-subtle bg-surface px-4 pt-2">
          <Tabs
            aria-label={t("editor.sections")}
            value={section}
            onChange={(next) => setSection(next as Section)}
            className="gap-0"
            items={tabs}
          />
        </div>
        {hasNotices ? (
          <div className="flex shrink-0 flex-col gap-2 border-b border-subtle bg-surface px-4 py-2.5">
            {notices}
          </div>
        ) : null}
        <div className="relative min-h-0 flex-1">
          {/* The code stays mounted: Monaco keeps its caret and its history between tabs. */}
          <div className={section === "code" ? "h-full" : "hidden"}>{code}</div>
          {section === "code" ? null : formPanel(section)}
        </div>
      </div>
      {naming ? (
        <NameDialog
          initial={{ title: buffer.file.title ?? "", description: buffer.file.description }}
          taken={taken}
          onClose={() => setNaming(false)}
          onSubmit={(named) => submit({ named })}
        />
      ) : null}
    </Page>
  )
}

/** A section's heading: its icon in a violet tile, its title and what it is about. */
const SectionHeading = ({
  title,
  description,
  icon: Icon,
}: {
  readonly title: string
  readonly description: string
  readonly icon: typeof Tag
}) => (
  <header className="flex items-start gap-3">
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-tint-violet text-tint-violet-fg">
      <Icon aria-hidden className="size-4" />
    </span>
    <div className="flex min-w-0 flex-col">
      <h2 className="text-heading text-primary">{title}</h2>
      <p className="text-small text-secondary">{description}</p>
    </div>
  </header>
)

/** The editor's bar: the way back, the script's title and state, and its actions. */
const EditorBar = ({
  title,
  status,
  actions,
}: {
  readonly title: ReactNode
  readonly status: ReactNode
  readonly actions: ReactNode
}) => (
  <header className="flex h-[52px] shrink-0 items-center gap-3 border-b border-subtle bg-surface px-4">
    <Breadcrumb steps={useBreadcrumb()} />
    <span aria-hidden className="text-disabled">
      /
    </span>
    <h1 className="min-w-0 truncate font-semibold text-primary text-title">{title}</h1>
    {status}
    {actions === null ? null : (
      <div className="ml-auto flex shrink-0 items-center gap-1.5">{actions}</div>
    )}
  </header>
)

/** "How it runs": how Daive runs it, what it receives and returns, what it may reach. */
const HowItRuns = () => {
  const t = useT(ScriptMessages)
  return (
    <section className="flex flex-col gap-2 border-t border-subtle pt-5">
      <h3 className="font-medium text-primary text-small">{t("editor.howItRuns")}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-4 text-small text-secondary marker:text-disabled">
        {[
          t("editor.howRuntime"),
          t("editor.howCwd"),
          t("editor.howInputs"),
          t("editor.howOutputs"),
          t("editor.howEnv"),
          t("editor.howEnd"),
          t("editor.howTrust"),
          t("editor.testHelp"),
        ].map((sentence) => (
          <li key={sentence}>{sentence}</li>
        ))}
      </ul>
    </section>
  )
}
