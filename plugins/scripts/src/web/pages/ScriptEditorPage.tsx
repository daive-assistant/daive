import {
  DraftMessages,
  type Issue,
  isOutsideWorkspaces,
  isTextKey,
  looksLikeSecretWrite,
  pageField,
  Refused,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Breadcrumb,
  Button,
  Chip,
  ConfirmDialog,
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
  ClaudeWriting,
  causeTextOf,
  DraftStatus,
  hrefOf,
  navigate,
  type PageProps,
  SessionDock,
  useActionLinks,
  useAutosave,
  useDraftPage,
  useDropUnread,
  useHost,
  useLaunch,
  usePageContext,
  useQuery,
  useShortcut,
  useUnreadProblem,
} from "@daive/sdk/web"
import { useAtom, useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  ArrowLeftRight,
  ChevronDown,
  CodeXml,
  Copy,
  Crosshair,
  Ellipsis,
  FileQuestion,
  FlaskConical,
  History,
  KeyRound,
  Play,
  RotateCcw,
  Save,
  Settings2,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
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
import { exampleTargetOf } from "../../shared/example.ts"
import { writesIssues } from "../../shared/issues.ts"
import {
  declaredWritesOf,
  type ScriptDraftState,
  type ScriptSource,
  type ScriptTypes,
} from "../../shared/rpcs.ts"
import { SCRIPT_KIND, SCRIPT_PROGRAM, type ScriptInfo, writesOf } from "../../shared/script.ts"
import { isStarter, SCRIPT_STARTERS } from "../../shared/starters.ts"
import { useAuthorDock, useAuthorWriting } from "../components/AuthorDock.tsx"
import { CodeWorkbench } from "../components/editor/CodeWorkbench.tsx"
import { ConflictBanner } from "../components/editor/ConflictBanner.tsx"
import { IdentityPane, RunPane } from "../components/editor/IdentityPane.tsx"
import { IoPane } from "../components/editor/IoPane.tsx"
import { LaunchPane } from "../components/editor/LaunchPane.tsx"
import { NameDialog } from "../components/editor/NameDialog.tsx"
import { SaveApprovalNote, useSaveApproval } from "../components/editor/SaveApprovalNote.tsx"
import { SecretsPane } from "../components/editor/SecretsPane.tsx"
import { IssueLines, type PaneProps } from "../components/editor/shared.tsx"
import { WritesPane } from "../components/editor/WritesPane.tsx"
import {
  bufferKey,
  createScriptDraftAtom,
  discardScriptDraftAtom,
  functionsAtom,
  issuesContextAtom,
  leavingDraftAtom,
  PLUGIN_ID,
  savedScriptAtom,
  saveScriptAtom,
  saveScriptDraftAtom,
  scriptDraftAtom,
  scriptSourceAtom,
  scriptsAtom,
  scriptTypesAtom,
  testScriptAtom,
  unsavedBufferAtom,
  writeScriptDraftAtom,
} from "../data/scripts.ts"
import {
  type AuthorSubject,
  type DraftOnDisk,
  diskOfDraft,
  draftApprovalOf,
  originOf,
  refusalOf,
} from "../model/author.ts"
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
  type Draft,
  draftIssues,
  hasShapeIssues,
  issueShows,
  issuesAt,
  launchIssuesOf,
  newDraft,
  sameDraft,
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
import { testInputsOf } from "../model/example.ts"
import { draftRoute, editorRoute, listRoute, newRoute } from "../routes.ts"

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

/**
 * The program's name for the language service: one model per script or draft, never on disk.
 */
const programPath = (subject: AuthorSubject) =>
  `/daive/scripts/${"draft" in subject ? `.draft-${subject.draft}` : subject.script}/${SCRIPT_PROGRAM}`

// ——— The pages ———

/**
 * `/p/scripts/s/:name` (`?claude=1`): a script's `script.json` and `script.ts`, the code in
 * Monaco with the modules' completion and the functions beside it, the guided form in tabs, Claude
 * docked beside them. It is followed live: a change on disk under my changes asks me whose
 * version to keep.
 */
export const ScriptEditorPage = ({ params }: PageProps) => {
  const query = useQuery()
  const name = params.name ?? ""
  return <SavedScript key={name} name={name} claude={query.get("claude") === "1"} />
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
            t("editor.secrets"),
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
  title,
  message,
  onRetry,
}: {
  readonly barTitle: string
  /** What could not be done; "This script could not be read" by default. */
  readonly title?: string | undefined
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
            title={title ?? t("editor.loadFailed")}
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
const SavedScript = ({ name, claude }: { readonly name: string; readonly claude: boolean }) => {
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
      claude={claude}
    />
  )
}

/** What a new script starts from, as the address of "New script" says it. */
type StartState =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Failed"; readonly message: Text }
  | { readonly _tag: "Ready"; readonly draft: Draft }

/**
 * What the editor of a new script shows before its draft is made: a starter (the blank one without
 * `starter`), or the script `from`, read once (and again on `retry`).
 */
const useStart = (starter: string | null, from: string | null) => {
  const read = useAtomSet(scriptSourceAtom, { mode: "promiseExit" })
  const [copied, setCopied] = useState<{ readonly from: string; readonly state: StartState }>()
  const load = useCallback(() => {
    if (from === null) return
    setCopied({ from, state: { _tag: "Loading" } })
    void read({ payload: { name: from } }).then((exit) =>
      setCopied({
        from,
        state: Exit.isSuccess(exit)
          ? { _tag: "Ready", draft: { name: "", file: exit.value.file, code: exit.value.code } }
          : { _tag: "Failed", message: failureOf(exit) },
      }),
    )
  }, [from, read])
  useEffect(load, [load])
  const blank = useMemo(() => newDraft(starter ?? undefined), [starter])
  const state: StartState =
    from === null
      ? { _tag: "Ready", draft: blank }
      : copied?.from === from
        ? copied.state
        : { _tag: "Loading" }
  return { state, retry: load }
}

/** A draft that is no more: discarded, or saved from another tab (its script is then a link away). */
const DraftGone = ({ savedAs }: { readonly savedAs: string | null }) => {
  const t = useT(ScriptMessages)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("draft"), state: pageField.technical("gone") },
  })
  return (
    <PageNotFound
      title={savedAs === null ? t("draft.goneTitle") : t("draft.savedTitle")}
      description={
        savedAs === null
          ? t("draft.goneDescription")
          : t("draft.savedDescription", { name: savedAs })
      }
      icon={FileQuestion}
      breadcrumb={useBreadcrumb()}
      back={
        savedAs === null
          ? { label: t("editor.backToScripts"), href: hrefOf(listRoute()) }
          : { label: t("draft.openScript"), href: hrefOf(editorRoute(savedAs)) }
      }
    />
  )
}

/** Nothing is followed while the draft is not on disk yet. */
const notMade: Atom.Atom<AsyncResult.AsyncResult<ScriptDraftState, unknown>> = Atom.make(
  AsyncResult.initial<ScriptDraftState, unknown>(),
)

/**
 * `/p/scripts/new` (`?starter=<id>`, `?from=<name>`, `?claude=1`) and `/p/scripts/d/:id`: the
 * editor of a draft, followed live as Claude writes it beside; what I type is written there too,
 * and "Create the script" names it. "New script" writes nothing as it opens: my first change, or
 * my first message to Claude, makes the draft, which then has its own address.
 */
export const ScriptDraftPage = ({ params }: PageProps) => {
  const t = useT(ScriptMessages)
  const claude = useQuery().get("claude") === "1"
  const { id, start, onMade } = useDraftPage(params.id ?? null, (one) => draftRoute(one, claude))
  const from = start?.get("from") ?? null
  const starter = start?.get("starter") ?? null
  const begun = useStart(starter, from)
  // Just made, its folder is not followed yet: what its making wrote.
  const [made, setMade] = useState<DraftOnDisk | null>(null)
  const atom = start === null ? scriptDraftAtom(id) : notMade
  const result = useAtomValue(atom)
  const retry = useAtomRefresh(atom)
  const leaving = useAtomValue(leavingDraftAtom)
  const setLeaving = useAtomSet(leavingDraftAtom)
  // Once its page is left (for the script it became, or the list), coming back to it says it is
  // gone, even in this tab.
  useEffect(() => () => setLeaving(null), [setLeaving])
  // The draft as last read, kept through a lost connection while the watch subscribes again.
  const watched = AsyncResult.isSuccess(result)
    ? result.value
    : AsyncResult.isFailure(result)
      ? Option.getOrUndefined(Option.map(result.previousSuccess, (one) => one.value))
      : made !== null && made.id === id
        ? made
        : undefined
  const barTitle = t("editor.newTitle")
  if (watched === undefined && start === null) {
    if (AsyncResult.isInitial(result)) return <EditorSkeleton title={barTitle} />
    const cause = AsyncResult.isFailure(result) ? result.cause : null
    // A draft that does not exist is refused; any other failure says why.
    if (cause !== null && Option.getOrUndefined(Cause.findErrorOption(cause)) instanceof Refused) {
      return <DraftGone savedAs={null} />
    }
    return (
      <EditorFailure
        barTitle={barTitle}
        title={t("draft.loadFailed")}
        message={cause === null ? { literal: "" } : causeTextOf(cause)}
        onRetry={retry}
      />
    )
  }
  if (watched?._tag === "Gone") {
    // Saved or discarded from here: where it leads is on its way.
    if (leaving === id) return <EditorSkeleton title={barTitle} />
    return <DraftGone savedAs={watched.savedAs} />
  }
  if (watched === undefined) {
    if (begun.state._tag === "Loading") return <EditorSkeleton title={barTitle} />
    if (begun.state._tag === "Failed") {
      const { message } = begun.state
      if (from !== null && isUnknown(message)) return <NotFound name={from} />
      return <EditorFailure barTitle={barTitle} message={message} onRetry={begun.retry} />
    }
  }
  return (
    <Editor
      key={id}
      initial={
        watched !== undefined
          ? diskOfDraft(watched)
          : { digest: "", draft: begun.state._tag === "Ready" ? begun.state.draft : newDraft() }
      }
      savedName={null}
      info={undefined}
      reload={undefined}
      draft={{
        id,
        onDisk: watched ?? null,
        from,
        origin: originOf({ claude, from, starter }),
        onMade: (one) => {
          setMade(one)
          onMade()
        },
      }}
      claude={claude}
    />
  )
}

// ——— The editor ———

interface EditorProps {
  /** What the editor starts from: the script or the draft as read. */
  readonly initial: Disk
  /** The script's name on disk; `null` for a draft. */
  readonly savedName: string | null
  /** The script as the list reads it, followed live. */
  readonly info: ScriptInfo | undefined
  /** Its folder was deleted while I edit it. */
  readonly gone?: boolean
  /** Reads the script again, as it is on disk now. */
  readonly reload: (() => Promise<Disk | null>) | undefined
  /**
   * A draft, as its watch reads it now: what I type is written there a moment after (Claude reads
   * it), what Claude writes shows at once, and "Create the script" names it. While it is not
   * `onDisk`, the first write makes it, under its `id`, and gives it (`onMade`): `from`, the script
   * it copies, and `origin`, what the list says it was made from.
   */
  readonly draft?:
    | {
        readonly id: string
        readonly onDisk: DraftOnDisk | null
        readonly from: string | null
        readonly origin: string | null
        readonly onMade: (made: DraftOnDisk) => void
      }
    | undefined
  /** Claude unfolded beside the editor ("Create with Claude", `?claude=1`). */
  readonly claude: boolean
}

const Editor = ({ initial, savedName, info, gone = false, reload, draft, claude }: EditorProps) => {
  const t = useT(ScriptMessages)
  const text = useText()
  const host = useHost()
  const links = useActionLinks(SCRIPT_KIND)
  const launch = useLaunch()
  const isNew = savedName === null
  const draftId = draft?.id ?? null
  const onDisk = draft?.onDisk ?? null
  const unmade = draft !== undefined && onDisk === null
  const subject: AuthorSubject = draftId !== null ? { draft: draftId } : { script: savedName ?? "" }

  // The buffer, against the folder as it is read.
  // What I did not save (or a draft did not write) when I left this editor is taken up again,
  // against the folder as it was read now: a change on disk since is a conflict for me to settle.
  const place = bufferKey(subject)
  const [kept, keep] = useAtom(unsavedBufferAtom(place))
  const unread = useUnreadProblem([`${place}:inputs`, `${place}:outputs`])
  const dropUnread = useDropUnread()
  const [state, dispatch] = useReducer(reduceBuffer, initial, (disk) =>
    kept === null ? initialBuffer(disk) : reduceBuffer(kept, { _tag: "Disk", disk }),
  )
  const stateRef = useRef<BufferState>(state)
  stateRef.current = state
  const buffer = state.buffer
  const dirty = isDirty(state)
  useEffect(() => {
    keep(dirty ? state : null)
  }, [dirty, state, keep])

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

  // A draft follows its watch: what Claude writes shows at once, or as a conflict over my changes.
  // The digest of its whole folder is what its first save names: the folder I was shown.
  const folderDigest = useRef(onDisk?.digest ?? "")
  useEffect(() => {
    if (onDisk === null) return
    folderDigest.current = onDisk.digest
    dispatch({ _tag: "Disk", disk: diskOfDraft(onDisk) })
  }, [onDisk])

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
  const diskIssues = dirty
    ? []
    : onDisk !== null
      ? onDisk.issues.filter(namedLater)
      : info !== undefined
        ? info.issues
        : []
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

  const leaving = useRef(false)
  // "Save": a saved script at once; a draft through its naming dialog ("Create the script").
  const save = useAtomSet(saveScriptAtom, { mode: "promiseExit" })
  const saveDraft = useAtomSet(saveScriptDraftAtom, { mode: "promiseExit" })
  const setLeavingDraft = useAtomSet(leavingDraftAtom)
  const markSaved = useAtomSet(savedScriptAtom)
  const [naming, setNaming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [stale, setStale] = useState(false)
  const [section, setSection] = useState<Section>("code")
  // Why the last save was refused, where I can act on it: Claude's turn, a draft changed since.
  const [refusal, setRefusal] = useState<Text | null>(null)
  const writing = useAuthorWriting(subject)
  // Claude's turn ended: what it refused no longer holds.
  useEffect(() => {
    if (!writing) setRefusal((now) => (now !== null && refusalOf(now) === "busy" ? null : now))
  }, [writing])

  // A draft is written as I type, a moment after: Claude reads what I wrote. Not over a version of
  // Claude's I did not settle, nor while "Create the script" saves it. A new one is made by its
  // first write, at once: writes go one at a time, and the draft's id is known before, so that
  // there is one, whatever I do meanwhile.
  const createDraft = useAtomSet(createScriptDraftAtom, { mode: "promiseExit" })
  const writeDraft = useAtomSet(writeScriptDraftAtom, { mode: "promiseExit" })
  const [makeFailure, setMakeFailure] = useState<Text | null>(null)
  const makeFailureRef = useRef<Text | null>(null)
  const autosave = useAutosave({
    key: JSON.stringify(buffer),
    dirty: draftId !== null && dirty && state.conflict === null && !saving,
    ...(unmade ? { delay: 0 } : {}),
    save: async () => {
      const now = stateRef.current
      // Asked by a message to Claude or by "Create the script", a new one is made as it is.
      if (draft === undefined || (!unmade && !isDirty(now))) return true
      if (now.conflict !== null) return false
      const { id } = draft
      const sent = now.buffer
      const create = async (): Promise<DraftOnDisk | null> => {
        const exit = await createDraft({
          payload: {
            id,
            file: sent.file,
            code: sent.code,
            from: draft.from,
            origin: draft.origin,
          },
        })
        makeFailureRef.current = Exit.isFailure(exit) ? failureOf(exit) : null
        setMakeFailure(makeFailureRef.current)
        return Exit.isSuccess(exit) ? exit.value : null
      }
      const write = async (base: string): Promise<DraftOnDisk | null> => {
        const exit = await writeDraft({
          payload: { id, file: sent.file, code: sent.code, base },
        })
        return Exit.isSuccess(exit) && exit.value._tag === "Draft" ? exit.value : null
      }
      let wrote = unmade ? await create() : await write(now.base.digest)
      // Made already by an answer that never came back: what I typed since is written over it.
      if (unmade && wrote !== null && !sameDraft(diskOfDraft(wrote).draft, sent)) {
        wrote = await write(wrote.base)
      }
      if (wrote === null) return false
      folderDigest.current = wrote.digest
      dispatch({ _tag: "Wrote", digest: wrote.base, draft: sent })
      if (unmade) draft.onMade(wrote)
      return true
    },
  })
  /** The draft on disk before something is done with it: `null`, or why it could not be made. */
  const { flush } = autosave
  const ensureMade = useCallback(
    async (): Promise<Text | null> =>
      (await flush()) ? null : (makeFailureRef.current ?? ScriptMessages.text("draft.notWritten")),
    [flush],
  )

  // Closing the tab loses what is not saved: the browser asks. A draft writes it as it goes, but
  // not over a version of Claude's I did not settle, nor after a write that failed.
  const unwritten =
    dirty && (draftId === null || unmade || state.conflict !== null || autosave.state === "failed")
  useEffect(() => {
    if (!unwritten) return
    const warn = (unload: BeforeUnloadEvent) => {
      if (!leaving.current) unload.preventDefault()
    }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unwritten])

  const showFirstIssue = (issues: ReadonlyArray<Issue>) => {
    const first = firstSectionWith((at) => issuesAt(issues, at).length > 0)
    if (first !== undefined) setSection(first)
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus(),
    )
  }
  /** Says a refusal where I can act on it; `true` when it was said so. */
  const refused = (message: Text): boolean => {
    if (refusalOf(message) === "other") return false
    setRefusal(message)
    setNaming(false)
    return true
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
    if (unread !== null) {
      setNaming(false)
      host.toast({ tone: "danger", title: unread })
      return null
    }
    // Claude may write at any moment of its turn: a save would approve what I did not see.
    if (writing) {
      refused(
        draftId === null
          ? ScriptMessages.text("refused.authorBusy")
          : DraftMessages.text("authorBusy"),
      )
      return null
    }
    if (isNew && named === undefined) {
      // A copy brings its script's other files: the note beside the button names them once they
      // are in the draft, before I approve them.
      if (unmade && draft.from !== null) {
        const failure = await ensureMade()
        if (failure !== null) {
          host.toast({ tone: "danger", title: failure })
          return null
        }
      }
      setRefusal(null)
      setNaming(true)
      return null
    }
    setSaving(true)
    let shown = current
    if (draftId !== null) {
      // What I typed last is written first: the folder saved is the one the editor shows.
      const failure = await ensureMade()
      if (failure !== null || stateRef.current.conflict !== null) {
        setSaving(false)
        return stateRef.current.conflict === null ? failure : null
      }
      shown = stateRef.current.buffer
    }
    const file = named === undefined ? shown.file : withNaming(shown.file, named)
    const name = named?.name ?? shown.name
    if (draftId !== null) setLeavingDraft(draftId)
    const exit =
      draftId === null
        ? await save({
            payload: {
              previous: savedName,
              name,
              file,
              code: shown.code,
              base: isNew ? null : stateRef.current.base.digest,
              force,
            },
          })
        : await saveDraft({
            payload: { id: draftId, name, file, code: shown.code, digest: folderDigest.current },
          })
    if (draftId !== null && Exit.isFailure(exit)) setLeavingDraft(null)
    setSaving(false)
    if (Exit.isSuccess(exit)) {
      const saved = exit.value
      dispatch({ _tag: "Wrote", digest: saved.digest, draft: { ...shown, name, file } })
      setServerIssues([])
      setAttempted(false)
      setTouched(new Set())
      setNaming(false)
      setStale(false)
      setRefusal(null)
      keep(null)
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
    if (refused(message)) return null
    if (named === undefined) {
      if (isChangedOnDisk(message)) setStale(true)
      else if (issues.length > 0) showFirstIssue(issues)
      else host.toast({ tone: "danger", title: message })
    } else if (issues.length > 0) {
      // Problems are fixed in their fields, not in the dialog.
      setNaming(false)
      showFirstIssue(issues)
      host.toast({ tone: "danger", title: message })
      return null
    }
    return message
  }
  const saveRef = useRef(submit)
  saveRef.current = submit

  // "Test": what the editor shows, saved or not, copied and offered to the launch dialog, filled
  // with example data (`example`), or as the script's launch would be, on a target I pick. Its
  // problems are shown as a save's.
  const makeTest = useAtomSet(testScriptAtom, { mode: "promiseExit" })
  const [testing, setTesting] = useState(false)
  const test = async (example: boolean) => {
    const current = stateRef.current.buffer
    setAttempted(true)
    if (hasShapeIssues(current) || localIssues.length > 0) {
      showFirstIssue(localIssues)
      return
    }
    setTesting(true)
    // A test is of a draft or of a script: its run's page leads back to it.
    const failure = unmade ? await ensureMade() : null
    if (failure !== null) {
      setTesting(false)
      host.toast({ tone: "danger", title: failure })
      return
    }
    const exit = await makeTest({
      payload: {
        script: savedName,
        draft: draftId,
        file: current.file,
        code: current.code,
        example,
      },
    })
    setTesting(false)
    if (Exit.isSuccess(exit)) {
      launch({
        targets: [],
        subject: exit.value.subject,
        ...(example ? { prefill: { inputs: testInputsOf(current.file) } } : {}),
      })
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
      page: pageField.technical(unmade ? "new" : draftId !== null ? "draft" : "editor"),
      ...(savedName === null ? {} : { script: pageField.reference(savedName) }),
      ...(draftId === null || unmade ? {} : { draft: pageField.technical(draftId) }),
      section: pageField.technical(section),
      state: pageField.technical(isNew ? "new" : dirty ? "modified" : "saved"),
    },
  })
  useDocumentTitle(dirty && !isNew ? `● ${title}` : title)

  const sectionCount = (one: Section) =>
    SECTION_FIELDS[one].reduce((n, at) => n + issuesAt(shown, at).length, 0)
  const unplaced = unplacedIssues(shown, PLACED)
  const canLaunch = !isNew && !dirty && info !== undefined && info.issues.length === 0
  // My launch approves the folder as it is: not while Claude may write in it, as a save.
  const launchBlocked = writing
    ? t("editor.launchWhileWriting")
    : canLaunch
      ? undefined
      : t("editor.launchNeedsSave")
  const folder = savedName === null ? null : folderOf(typesValue, savedName)

  // "Discard the draft": its folder goes, with what Claude wrote in it, once I confirm.
  const discardDraft = useAtomSet(discardScriptDraftAtom, { mode: "promiseExit" })
  const [discarding, setDiscarding] = useState(false)

  const menu: ReadonlyArray<MenuEntry> = [
    draftId === null || unmade
      ? {
          key: "discard",
          label: t("editor.discardChanges"),
          icon: RotateCcw,
          disabled: !dirty && unread === null,
          onSelect: () => {
            dropUnread(place)
            dispatch({ _tag: "Discard" })
            setTouched(new Set())
            setAttempted(false)
            setServerIssues([])
            setStale(false)
          },
        }
      : {
          key: "discardDraft",
          label: t("draft.discard"),
          icon: Trash2,
          tone: "danger",
          onSelect: () => setDiscarding(true),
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
          ...links.map((link) => ({
            key: link.id,
            label: text(link.label),
            ...(link.icon === undefined ? {} : { icon: link.icon }),
            href: hrefOf(link.route(savedName)),
          })),
        ]),
  ]

  // What a save approves, as the folder is on disk: one I did not approve as it is (Claude, a
  // `git pull`, another editor changed it) is saved, and so approved, with nothing edited.
  const read = useSaveApproval(savedName, info?.digest)
  const draftApproval = useMemo(
    () =>
      draftId === null
        ? null
        : AsyncResult.success(draftApprovalOf(onDisk ?? { digest: "", others: [] })),
    [draftId, onDisk],
  )
  const approval = draftApproval === null ? read : { result: draftApproval, refresh: () => {} }
  const unapproved =
    !isNew && AsyncResult.isSuccess(approval.result) && !approval.result.value.approved
  // The writes a save lets it make alone, as declared. While one names no function that writes
  // today, a save approves nothing: the day a plugin offers it, the script would make it alone.
  const { declaredWrites, notWrites } = useMemo(() => {
    const known = AsyncResult.isSuccess(functions) ? functions.value : []
    return {
      declaredWrites: declaredWritesOf(buffer.file, known),
      notWrites: new Set(
        writesOf(buffer.file).filter(
          (id) =>
            known.length > 0 &&
            !looksLikeSecretWrite(id) &&
            !known.some((one) => one.id === id && one.effect === "write"),
        ),
      ),
    }
  }, [buffer.file, functions])

  const status = (
    <>
      {draftId !== null ? (
        // Over a version of Claude's I did not settle, my changes wait unwritten: "Not saved". Nothing
        // left to write after I took Claude's version: no "Not saved" then.
        <DraftStatus
          state={
            state.conflict !== null
              ? "failed"
              : unmade && (autosave.state === "idle" || (!dirty && autosave.state === "failed"))
                ? "unborn"
                : !dirty && autosave.state === "failed"
                  ? "saved"
                  : autosave.state
          }
        />
      ) : dirty ? (
        <Chip dot="waiting">{t("editor.stateModified")}</Chip>
      ) : notWrites.size > 0 ? (
        <Chip dot="waiting">{t("editor.stateNotApprovable")}</Chip>
      ) : unapproved ? (
        <Chip dot="waiting">{t("editor.stateNotApproved")}</Chip>
      ) : (
        <Chip dot="success">{t("editor.stateSaved")}</Chip>
      )}
      {writing ? <ClaudeWriting /> : null}
    </>
  )

  const actions = (
    <>
      {exampleTargetOf(buffer.file) === null ? (
        <Tooltip content={t("editor.testHelp")}>
          <Button
            variant="ghost"
            size="sm"
            icon={FlaskConical}
            pending={testing}
            onClick={() => void test(true)}
          >
            {t("editor.test")}
          </Button>
        </Tooltip>
      ) : (
        <Menu
          aria-label={t("editor.test")}
          align="end"
          width="actions"
          items={[
            {
              key: "example",
              icon: FlaskConical,
              label: t("editor.testExample"),
              description: t("editor.testExampleHelp"),
              onSelect: () => void test(true),
            },
            {
              key: "target",
              icon: Crosshair,
              label: t("editor.testTarget"),
              description: t("editor.testTargetHelp"),
              onSelect: () => void test(false),
            },
          ]}
          trigger={
            <Button
              variant="ghost"
              size="sm"
              icon={FlaskConical}
              iconEnd={ChevronDown}
              pending={testing}
            >
              {t("editor.test")}
            </Button>
          }
        />
      )}
      {isNew ? null : (
        <Button
          variant="secondary"
          size="sm"
          icon={Play}
          disabledReason={launchBlocked}
          onClick={() =>
            savedName === null
              ? undefined
              : launch({ targets: [], subject: { kind: SCRIPT_KIND, name: savedName } })
          }
        >
          {t("menu.launch")}
        </Button>
      )}
      {(
        draft === undefined
          ? info === undefined
          : declaredWrites.length === 0 && (onDisk?.others ?? []).length === 0
      ) ? null : (
        <SaveApprovalNote
          result={approval.result}
          refresh={approval.refresh}
          writes={declaredWrites}
          notWrites={notWrites}
        />
      )}
      <Button
        variant="primary"
        size="sm"
        icon={Save}
        shortcut="Mod+S"
        pending={saving && !naming}
        disabled={!isNew && !dirty && (!unapproved || notWrites.size > 0)}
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

  const notMadeYet = unmade && dirty && makeFailure !== null
  const notices = (
    <>
      {notMadeYet ? (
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
      {refusal === null ? null : (
        <Banner
          tone="waiting"
          icon={refusalOf(refusal) === "busy" ? Sparkles : History}
          onDismiss={() => setRefusal(null)}
        >
          <TextView text={refusal} />
        </Banner>
      )}
      {state.conflict === null ? null : (
        <ConflictBanner
          mine={buffer}
          theirs={state.conflict.draft}
          of={draftId === null ? "disk" : "draft"}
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
  const hasNotices =
    notMadeYet ||
    gone ||
    refusal !== null ||
    state.conflict !== null ||
    stale ||
    unplaced.length > 0

  const panes: PaneProps = { draft: buffer, change, errorAt, issues: shown, place }
  // Claude's turn ended: what it wrote is on disk, and so is what a save would approve.
  const dock = useAuthorDock(subject, claude, approval.refresh, unmade ? ensureMade : undefined)

  const code = (
    <CodeWorkbench
      draft={buffer}
      onCode={onCode}
      path={programPath(subject)}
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
      secrets: {
        title: t("editor.secrets"),
        description: t("editor.secretsDescription"),
        icon: KeyRound,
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
                <HowItRuns anywhere={isOutsideWorkspaces(buffer.file)} />
              </div>
            </>
          ) : one === "io" ? (
            <IoPane {...panes} />
          ) : one === "writes" ? (
            <WritesPane {...panes} />
          ) : one === "secrets" ? (
            <SecretsPane
              {...panes}
              saved={
                isNew || dirty || info === undefined
                  ? null
                  : { name: info.name, file: info.file, digest: info.digest }
              }
            />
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
    { value: "secrets", label: t("editor.secrets"), icon: KeyRound },
  ].map((one) => {
    // Narrow (Claude beside it, a small window), the other tabs keep their icon and badge only.
    const item = {
      ...one,
      label:
        one.value === section ? (
          one.label
        ) : (
          <span className="sr-only @[600px]/editor:not-sr-only">{one.label}</span>
        ),
    }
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
        <SessionDock {...dock} className="min-h-0 flex-1">
          <EditorBody>
            <div className="flex shrink-0 items-end gap-4 border-b border-subtle bg-surface px-4 pt-2">
              <Tabs
                aria-label={t("editor.sections")}
                value={section}
                onChange={(next) => setSection(next as Section)}
                // Narrower than its tabs still, the row scrolls instead of hiding them.
                className="min-w-0 gap-0"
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
          </EditorBody>
        </SessionDock>
      </div>
      {draftId === null ? null : (
        <ConfirmDialog
          open={discarding}
          onOpenChange={setDiscarding}
          tone="danger"
          title={t("draft.discardTitle")}
          body={t("draft.discardBody")}
          confirmLabel={t("draft.discardConfirm")}
          onConfirm={async () => {
            setLeavingDraft(draftId)
            const exit = await discardDraft({ payload: { id: draftId } })
            if (Exit.isFailure(exit)) {
              setLeavingDraft(null)
              throw exit.cause
            }
            leaving.current = true
            keep(null)
            dropUnread(place)
            host.toast({ tone: "success", title: ScriptMessages.text("draft.discarded") })
            navigate(listRoute(), { replace: true })
          }}
          describeError={(cause) =>
            Cause.isCause(cause) ? <TextView text={causeTextOf(cause)} /> : null
          }
        />
      )}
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

/** Beside Claude: the tabs, the notices and the section shown, one column. */
const EditorBody = ({ children }: { readonly children: ReactNode }) => (
  <div className="@container/editor flex h-full min-h-0 min-w-0 flex-col">{children}</div>
)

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

/**
 * The editor's bar: the way back, the script's title and state, and its actions, which go to a
 * line of their own (and wrap) when the window is too narrow for one.
 */
const EditorBar = ({
  title,
  status,
  actions,
}: {
  readonly title: ReactNode
  readonly status: ReactNode
  readonly actions: ReactNode
}) => (
  <header className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 page-corner-4 border-b border-subtle bg-surface py-2 pl-4">
    <Breadcrumb steps={useBreadcrumb()} />
    <span aria-hidden className="text-disabled">
      /
    </span>
    <h1 className="min-w-0 truncate font-semibold text-primary text-title">{title}</h1>
    {status}
    {actions === null ? null : (
      <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
        {actions}
      </div>
    )}
  </header>
)

/** "How it runs": how Daive runs it, what it receives and returns, what it may reach. */
const HowItRuns = ({ anywhere }: { readonly anywhere: boolean }) => {
  const t = useT(ScriptMessages)
  return (
    <section className="flex flex-col gap-2 border-t border-subtle pt-5">
      <h3 className="font-medium text-primary text-small">{t("editor.howItRuns")}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-4 text-small text-secondary marker:text-disabled">
        {[
          t("editor.howRuntime"),
          t(anywhere ? "editor.howCwdAnywhere" : "editor.howCwd"),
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
