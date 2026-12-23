import {
  type CatalogSnapshot,
  type Issue,
  isEnded,
  issueText,
  newDraftId,
  Refused,
  type Run,
  type RunStepRead,
  subjectKey,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  ConfirmDialog,
  downloadText,
  type ExitRef,
  FlowCanvas,
  IconButton,
  Input,
  Menu,
  type MenuEntry,
  Page,
  TabPanel,
  Tabs,
  useDocumentTitle,
} from "@daive/sdk/ui"
import {
  ClaudeWriting,
  causeTextOf,
  DraftConflictBanner,
  DraftStatus,
  hrefOf,
  type LaunchInput,
  navigate,
  runAtom,
  SessionDock,
  useAutosave,
  useDropUnread,
  useHost,
  useShortcut,
  useUnreadProblem,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  ArrowLeft,
  ArrowRight,
  Braces,
  Copy,
  Download,
  Ellipsis,
  FlaskConical,
  Group,
  History as HistoryIcon,
  Play,
  Redo2,
  Save,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Undo2,
} from "lucide-react"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { BENCH_ITEMS, draftActionName } from "../../shared/bench.ts"
import { issuesOf } from "../../shared/check.ts"
import {
  allSteps,
  type Placed,
  printDocument,
  type Step,
  type WorkflowDocument,
} from "../../shared/document.ts"
import { type Ref, type Trusted, valueAt } from "../../shared/refs.ts"
import type { BenchState, From, WorkflowEntry } from "../../shared/rpcs.ts"
import { discardBenchAtom, keepBenchAtom, openBenchAtom, writeBenchAtom } from "../data/atoms.ts"
import {
  followedAtom,
  type RunHeads,
  runHeadsAtom,
  stepValuesAtom,
  stopRunAtom,
} from "../data/runs.ts"
import { changedSteps } from "../model/author.ts"
import {
  caughtUp,
  type Direction,
  isForeign,
  issuesByCard,
  keyOfStep,
  nearestCard,
  readAs,
  recapOf,
  type Written,
  watchesUnfollowed,
  wroteAs,
} from "../model/bench.ts"
import {
  amended,
  duplicateStep,
  type History,
  historyOf,
  locate,
  moveStep,
  pushed,
  redone,
  removeStep,
  stepsAt,
  undone,
  updateStep,
  type WrapKind,
  wrapIn,
} from "../model/edit.ts"
import { exitAfter, insertAtExit, moveToExit } from "../model/exits.ts"
import { graphOf, itemCountOf, makeLayoutCache, START } from "../model/graph.ts"
import { paletteOf, stepOfType } from "../model/palette.ts"
import { benchRoute, listRoute, workflowRoute } from "../routes.ts"
import { useAuthorDock, useAuthorWriting } from "./AuthorDock.tsx"
import { useCanvas, useCardLook, useStepTitle } from "./canvasNodes.ts"
import { fieldsPlace } from "./FieldsEditor.tsx"
import { InspectorPanel } from "./InspectorPanel.tsx"
import { IssuesMenu } from "./IssuesMenu.tsx"
import { JsonPanel } from "./JsonPanel.tsx"
import { KeepDialog } from "./KeepDialog.tsx"
import { LaunchInspector } from "./LaunchInspector.tsx"
import { LaunchOnButton, launchKindsOf, useLaunchOn } from "./LaunchOn.tsx"
import { RunAsks } from "./RunAsks.tsx"
import { RunPicker } from "./RunPicker.tsx"
import { StepEditor } from "./StepEditor.tsx"
import { StepTry } from "./StepTry.tsx"
import { TryBar } from "./TryBar.tsx"

/** The kind of action a workflow is launched as. */
export const WORKFLOW_KIND = "workflow"
/** Letters typed in one field within this time are one step of undo. */
const TYPING_MS = 1_000
const WRAPS: ReadonlyArray<WrapKind> = ["if", "parallel", "each", "repeat"]

const noHeads: Atom.Atom<RunHeads | null> = Atom.make<RunHeads | null>(null)
const unknownFollowed: Atom.Atom<boolean | null> = Atom.make<boolean | null>(null)
const noRun: Atom.Atom<AsyncResult.AsyncResult<Run, unknown>> = Atom.make(
  AsyncResult.initial<Run, unknown>(),
)
const noValues: Atom.Atom<ReadonlyMap<string, RunStepRead>> = Atom.make(
  new Map() as ReadonlyMap<string, RunStepRead>,
)

const same = (a: WorkflowDocument, b: WorkflowDocument): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b)

type Opened = Extract<BenchState, { _tag: "Bench" }>

export interface EditorProps {
  /** The draft's id, or the one it will have once made. */
  readonly id: string
  /** What the server follows of the draft; `null` while it is not made (or not read yet). */
  readonly bench: Opened | null
  /** The workflow of the project shown as its file says it; `null` for a new one or a draft. */
  readonly saved: WorkflowEntry | null
  readonly initial: WorkflowDocument
  /** What the draft will be made from. */
  readonly from: From
  /** Claude unfolded beside it as it opens (« Write with Claude »). */
  readonly claude: boolean
  readonly catalog: CatalogSnapshot
  /** The draft is made; `actual`: its id, another one when a draft was open already. */
  readonly onMade: (actual: string) => void
  /** The draft is about to go, kept or thrown away here, and the page with it; `false`: it stays. */
  readonly onLeaving: (leaving: boolean) => void
}

/**
 * The editor of a workflow: its canvas, whole; over it what can be added and the bar of its tries;
 * on its right the settings of the card I pick, its JSON, or Claude.
 */
export const Editor = ({
  id,
  bench,
  saved: file,
  initial,
  from,
  claude,
  catalog,
  onMade,
  onLeaving,
}: EditorProps) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const host = useHost()
  const lookOf = useCardLook()
  const titleIn = useStepTitle()
  const [history, setHistory] = useState<History>(() => historyOf(initial))
  const present = history.present
  // What the draft's file holds as I last wrote or read it; `null` while the draft is not made.
  const [written, setWritten] = useState<Written | null>(() =>
    bench?.entry.document == null ? null : readAs(bench.entry.document, bench.entry.digest),
  )
  const [writing, setWriting] = useState(false)
  const [failure, setFailure] = useState<Text | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [json, setJson] = useState(false)
  /** Counts what I applied as JSON: the canvas then shows it whole. */
  const [applied, setApplied] = useState(0)
  const [tab, setTab] = useState<"settings" | "try">("settings")
  const [addFrom, setAddFrom] = useState<{ from: ExitRef; key: number } | null>(null)
  const [keeping, setKeeping] = useState(false)
  const [picking, setPicking] = useState(false)
  const [flashed, setFlashed] = useState<{ ids: ReadonlyArray<string>; key: number } | null>(null)
  const panel = useRef<HTMLDivElement | null>(null)
  const canvas = useRef<HTMLDivElement | null>(null)

  const made = written !== null
  const dirty = made ? !same(present, written.document) : !same(present, initial)
  const entry = bench?.entry ?? null
  /** The workflow of the project it edits; `null` for a new one. */
  const name = bench?.of ?? file?.name ?? null
  // The file changed, and not by a write of mine: Claude, or another tab.
  const foreign = entry !== null && written !== null && !writing && isForeign(written, entry.digest)
  const stale = foreign && dirty

  // Nothing of mine waits: the editor follows the file, the cards Claude changed flash.
  useEffect(() => {
    if (!foreign || dirty || entry?.document == null) return
    const next = entry.document
    setHistory((now) => pushed(now, next))
    setWritten(readAs(next, entry.digest))
    const changed = changedSteps(present, next)
    if (changed.length > 0) setFlashed((now) => ({ ids: changed, key: (now?.key ?? 0) + 1 }))
  }, [foreign, dirty, entry, present])

  // The watch tells my own writes too, a moment after they answered.
  useEffect(() => {
    if (entry === null || writing) return
    setWritten((now) => (now === null ? now : caughtUp(now, entry.digest)))
  }, [entry, writing])

  // Made by another page meanwhile: its file is what I change from now on.
  useEffect(() => {
    if (made || writing || entry?.document == null) return
    const theirs = entry.document
    setHistory((now) => (same(now.present, initial) ? historyOf(theirs) : now))
    setWritten(readAs(theirs, entry.digest))
  }, [made, writing, entry, initial])

  // Not changed here: the workflow shown is the one its file says, when it changes on disk.
  const shownInitial = useRef(initial)
  useEffect(() => {
    if (made || same(shownInitial.current, initial)) return
    const before = shownInitial.current
    shownInitial.current = initial
    setHistory((now) => (same(now.present, before) ? historyOf(initial) : now))
  }, [made, initial])

  const openBench = useAtomSet(openBenchAtom, { mode: "promiseExit" })
  const writeBench = useAtomSet(writeBenchAtom, { mode: "promiseExit" })
  /** Writes what the editor shows, making the draft first when it is not: why not, or `null`. */
  const write = async (): Promise<Text | null> => {
    if (!made) {
      const opened = await openBench({ payload: { id, from } })
      if (Exit.isFailure(opened)) return causeTextOf(opened.cause)
      if (opened.value.id !== id) {
        onMade(opened.value.id)
        return null
      }
    }
    const document = present
    setWriting(true)
    const exit = await writeBench({
      payload: { id, document, base: written?.digest ?? null },
    })
    setWriting(false)
    if (Exit.isFailure(exit)) return causeTextOf(exit.cause)
    setWritten((now) => wroteAs(now, document, exit.value.digest))
    if (!made) onMade(id)
    return null
  }
  const autosave = useAutosave({
    key: JSON.stringify(present),
    dirty: dirty && !stale,
    ...(made ? {} : { delay: 0 }),
    save: async () => {
      if (made && !dirty) return true
      const refusal = await write()
      setFailure(refusal)
      return refusal === null
    },
  })

  // ——— Claude ———

  // `⌘I` unfolds Claude beside the canvas, as « Write with Claude » did as it opened.
  const [askedClaude, setAskedClaude] = useState(claude)
  useEffect(() => {
    if (!askedClaude) return
    const frame = requestAnimationFrame(() => setAskedClaude(false))
    return () => cancelAnimationFrame(frame)
  }, [askedClaude])
  // My first message to Claude makes the draft it writes in, as my first change would.
  const writeRef = useRef(write)
  writeRef.current = write
  const madeRef = useRef(made)
  madeRef.current = made
  const makeDraft = useCallback(
    async (): Promise<Text | null> => (madeRef.current ? null : writeRef.current()),
    [],
  )
  const dock = useAuthorDock(id, askedClaude, makeDraft)
  const claudeWriting = useAuthorWriting(id)

  // ——— Changing it ———

  const typing = useRef<{ readonly group: string; readonly at: number } | null>(null)
  /** A change, one step of undo; those of a same `group`, close in time, are one together. */
  const change = useCallback(
    (next: (now: WorkflowDocument) => WorkflowDocument, group: string | null = null) => {
      const last = typing.current
      const now = Date.now()
      const goesOn = group !== null && last?.group === group && now - last.at < TYPING_MS
      typing.current = group === null ? null : { group, at: now }
      setHistory((held) => (goesOn ? amended : pushed)(held, next(held.present)))
    },
    [],
  )
  /** Undo and redo: a step that is not there any more is not picked. */
  const travel = (to: (now: History) => History) => {
    typing.current = null
    setHistory(to)
  }
  const steps = useMemo(
    () => new Map(allSteps(present.steps).map((placed) => [placed.step.id, placed])),
    [present],
  )
  const picked = selected === null ? undefined : steps.get(selected)
  const pick = useCallback((card: string | null) => {
    setSelected(card)
    if (card !== null) setJson(false)
  }, [])

  const palette = useMemo(
    () => paletteOf(catalog, text, (kind, step) => lookOf(kind, step)),
    [catalog, text, lookOf],
  )
  const add = (type: string, at: ExitRef) => {
    const label = palette.find((item) => item.type === type)?.label ?? ""
    const step = stepOfType(present, type, label)
    if (step === null) return
    change((now) => insertAtExit(now, at, step))
    setTab("settings")
    pick(step.id)
  }
  const remove = (card: string) => {
    change((now) => removeStep(now, card))
    pick(null)
  }
  const duplicate = (card: string) => {
    const { document, copy } = duplicateStep(present, card)
    if (copy === null) return
    change(() => document)
    pick(copy)
  }

  // ——— What the last try says ———

  const trace = bench?.trace ?? null
  const tried = trace?.run ?? null
  const run = useAtomValue(tried === null ? noRun : runAtom(tried))
  const forgotten =
    tried !== null &&
    AsyncResult.isFailure(run) &&
    Option.getOrUndefined(Cause.findErrorOption(run.cause)) instanceof Refused
  const trying = AsyncResult.isSuccess(run) && !isEnded(run.value.status)
  const heads = useAtomValue(tried === null ? noHeads : runHeadsAtom(tried))
  const keys = useMemo(
    () =>
      [...steps.keys()]
        .map((step) => keyOfStep(present, step))
        .filter((key): key is string => key !== null),
    [present, steps],
  )
  const ended = AsyncResult.isSuccess(run) && isEnded(run.value.status)
  const values = useAtomValue(tried === null || !ended ? noValues : stepValuesAtom(tried, keys))
  const read = useCallback(
    (ref: Ref): Trusted | null => {
      if (ref.head === "input") {
        const value = trace?.request?.inputs[ref.path[0] ?? ""]
        return value === undefined
          ? null
          : { value: valueAt(value, ref.path.slice(1)), trust: "own" }
      }
      const key = keyOfStep(present, ref.head)
      const outputs = key === null ? undefined : values.get(key)?.values.outputs
      const [output, ...rest] = ref.path
      const gave = output === undefined ? undefined : outputs?.[output]
      return gave === undefined ? null : { value: valueAt(gave.value, rest), trust: gave.trust }
    },
    [present, values, trace],
  )

  // ——— The canvas ———

  const issues = useMemo(
    () => issuesOf(draftActionName(id), present, catalog),
    [id, present, catalog],
  )
  const byCard = useMemo(() => issuesByCard(present, issues), [present, issues])
  const cache = useMemo(() => makeLayoutCache(), [])
  const layout = cache.layoutOf(present)
  const fates = bench?.fates ?? {}
  const graph = useMemo(
    () => graphOf(present, trying ? (heads ?? new Map()) : null, trying ? {} : fates, layout),
    [present, trying, heads, fates, layout],
  )
  const target =
    trace?.request === null || trace === null
      ? undefined
      : Object.values(trace.request.targets).flat()[0]
  // A wait on the target's state can only watch a target its kind reads: it is said beforehand.
  const followed = useAtomValue(target === undefined ? unknownFollowed : followedAtom(target))
  const targetLabel =
    target === undefined
      ? ""
      : ((AsyncResult.isSuccess(run)
          ? Object.values(run.value.targets)
              .flat()
              .find((one) => one.kind === target.kind && one.id === target.id)?.label
          : undefined) ?? target.id)
  const startsFrom = [...new Set((present.bindings ?? []).map((one) => one.kind))]
    .map((kind) => {
      const info = catalog.targetKinds.find((it) => it.kind === kind)
      return info === undefined ? kind : text(info.label)
    })
    .join(", ")
  const start = {
    label: t("editor.launchCard"),
    summary:
      target !== undefined
        ? t("bench.on", { target: targetLabel })
        : startsFrom === ""
          ? t("editor.byItself")
          : startsFrom,
  }
  const edit = useMemo(
    () => ({
      issues: new Map([...byCard.entries()].map(([card, list]) => [card, list.length])),
      selected,
    }),
    [byCard, selected],
  )
  const flow = useCanvas(graph, start, edit)
  const cardTitle = (card: string): string => {
    const step = steps.get(card)?.step
    return step === undefined ? t("editor.draftProblems") : titleIn(step)
  }

  // ——— What runs ———

  // Of its lists, their first item; nothing to say of it when it reads none.
  const items = useMemo(
    () => (allSteps(present.steps).some(({ step }) => step.kind === "each") ? BENCH_ITEMS : null),
    [present.steps],
  )
  const launchOf = useCallback(
    (until: string | null, items: number | null): LaunchInput => {
      const request = trace?.request ?? null
      return {
        targets: request === null ? [] : Object.values(request.targets).flat(),
        subject: { kind: WORKFLOW_KIND, name: draftActionName(id) },
        ...(request === null
          ? {}
          : { prefill: { inputs: request.inputs, workspace: request.workspace } }),
        reuse: {
          run: tried,
          // A run adopted serves only the first try: the next one keeps from it.
          adopt: tried === null ? (trace?.adopt ?? {}) : {},
          until,
          items,
        },
        after: "stay",
      }
    },
    [id, trace, tried],
  )
  const ready = made && !dirty && !writing && issues.length === 0 && present.steps.length > 0
  const launchKinds = useMemo(() => launchKindsOf(present), [present])
  const launchOn = useLaunchOn()
  const [stopping, setStopping] = useState<LaunchInput | null>(null)
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })
  const stopTry = async (): Promise<boolean> => {
    if (tried === null) return true
    const exit = await stop({ payload: { id: tried } })
    if (Exit.isSuccess(exit)) return true
    host.toast({ tone: "danger", title: WorkflowsMessages.text("bench.stopFailed") })
    return false
  }

  /**
   * A try's button: the core's `LaunchButton` (it says on what and what is kept); while a try of
   * this draft runs, it first offers to stop it; while what I typed is not written, it waits.
   * Before the draft is made, it makes it.
   */
  const runButton = (label: Text, input: LaunchInput, shortcut?: string) =>
    !made && issues.length === 0 ? (
      <Button
        variant="secondary"
        icon={FlaskConical}
        onClick={async () => setFailure(await makeDraft())}
      >
        {t("editor.tryIt")}
      </Button>
    ) : !ready ? (
      <Button
        variant="secondary"
        icon={Play}
        disabledReason={issues[0] === undefined ? undefined : text(issueText(issues[0]))}
        disabled={issues[0] === undefined}
      >
        {text(label)}
      </Button>
    ) : trying ? (
      <Button variant="secondary" icon={Square} onClick={() => setStopping(input)}>
        {text(label)}
      </Button>
    ) : input.targets.length === 0 && launchKinds.length > 0 ? (
      <LaunchOnButton
        id={shortcut ?? "try"}
        label={label}
        shortcut={shortcut}
        onClick={() => launchOn.launch(input, launchKinds)}
      />
    ) : (
      <host.LaunchButton
        input={input}
        label={label}
        {...(shortcut === undefined ? {} : { shortcut })}
      />
    )

  // ——— Keeping it, or not ———

  const keep = useAtomSet(keepBenchAtom, { mode: "promiseExit" })
  const discard = useAtomSet(discardBenchAtom, { mode: "promiseExit" })
  const unread = useUnreadProblem([
    fieldsPlace(id, null),
    ...[...steps.values()].flatMap(({ step }) =>
      step.kind === "ask" || step.kind === "code" ? [fieldsPlace(id, step.id)] : [],
    ),
  ])
  const dropUnread = useDropUnread()
  /** Once kept: with the writes my save let leave without asking, whoever added them. */
  const keptTitle = (kept: WorkflowEntry) => {
    const writes = kept.document?.writes ?? []
    return writes.length === 0
      ? WorkflowsMessages.text("editor.kept")
      : WorkflowsMessages.text("editor.keptAllowing", { writes: writes.join(", ") })
  }
  const save = async () => {
    if (unread !== null) {
      host.toast({ tone: "danger", title: unread })
      return
    }
    if (present.steps.length === 0 || (!made && name !== null)) return
    const refusal = await makeDraft()
    setFailure(refusal)
    if (refusal !== null || !(await autosave.flush())) return
    if (name === null) {
      setKeeping(true)
      return
    }
    onLeaving(true)
    const exit = await keep({ payload: { id, name, label: present.label, ask: [] } })
    if (Exit.isSuccess(exit)) navigate(workflowRoute(name), { replace: true })
    else onLeaving(false)
    host.toast(
      Exit.isFailure(exit)
        ? { tone: "danger", title: causeTextOf(exit.cause) }
        : { tone: "success", title: keptTitle(exit.value) },
    )
  }
  const throwAway = async () => {
    onLeaving(true)
    const exit = await discard({ payload: { id } })
    if (Exit.isFailure(exit)) {
      onLeaving(false)
      return
    }
    dropUnread(id)
    navigate(name === null ? listRoute() : workflowRoute(name))
  }
  const copyIt = async () => {
    if (name === null) return
    const copy = newDraftId(Date.now(), Math.random())
    const exit = await openBench({ payload: { id: copy, from: { _tag: "Copy", name } } })
    if (Exit.isSuccess(exit)) navigate(benchRoute(exit.value.id))
    else host.toast({ tone: "danger", title: WorkflowsMessages.text("list.openFailed") })
  }
  const launchBlocked =
    name === null || made || dirty
      ? t("editor.launchDraft")
      : issues.length > 0
        ? t("editor.launchProblems")
        : undefined

  // ——— The keys ———

  const group = WorkflowsMessages.text("bench.keys")
  /** A key of the panel's own fields and buttons is not about the card. */
  const inPanel = () => panel.current?.contains(document.activeElement) === true
  const go = (direction: Direction) => () => {
    if (!inPanel()) pick(nearestCard(graph.nodes, selected, direction))
  }
  const key = (name: string, keys: ReadonlyArray<string>, label: Text, run: () => void) => ({
    id: `workflows.bench.${name}`,
    keys,
    scope: "editor" as const,
    group,
    label,
    run,
  })
  const m = WorkflowsMessages.text
  useShortcut(key("left", ["arrowleft"], m("bench.keyLeft"), go("left")), [graph, selected])
  useShortcut(key("right", ["arrowright"], m("bench.keyRight"), go("right")), [graph, selected])
  useShortcut(key("up", ["arrowup"], m("bench.keyUp"), go("up")), [graph, selected])
  useShortcut(key("down", ["arrowdown"], m("bench.keyDown"), go("down")), [graph, selected])
  useShortcut(
    key("add", ["t"], m("bench.keyAdd"), () =>
      setAddFrom((now) => ({ from: exitAfter(present, selected), key: (now?.key ?? 0) + 1 })),
    ),
    [selected, present],
  )
  useShortcut(
    key("moveUp", ["alt+arrowleft", "alt+arrowup"], m("bench.moveUp"), () => {
      if (picked !== undefined) change((now) => moveStep(now, picked.step.id, "up"))
    }),
    [picked, change],
  )
  useShortcut(
    key("moveDown", ["alt+arrowright", "alt+arrowdown"], m("bench.moveDown"), () => {
      if (picked !== undefined) change((now) => moveStep(now, picked.step.id, "down"))
    }),
    [picked, change],
  )
  useShortcut(
    key("duplicate", ["mod+d"], m("bench.keyDuplicate"), () => {
      if (picked !== undefined) duplicate(picked.step.id)
    }),
    [picked, present],
  )
  useShortcut(
    key("remove", ["backspace", "delete"], m("bench.keyRemove"), () => {
      if (picked !== undefined && !inPanel()) remove(picked.step.id)
    }),
    [picked, change],
  )
  useShortcut(
    key("undo", ["mod+z"], m("bench.undo"), () => travel(undone)),
    [],
  )
  useShortcut(
    key("redo", ["mod+shift+z"], m("bench.redo"), () => travel(redone)),
    [],
  )
  useShortcut(
    key("save", ["mod+s"], m("bench.save"), () => void save()),
    [bench, present, name, autosave.flush],
  )
  useShortcut(
    key("json", ["mod+shift+j"], m("editor.json"), () => setJson((open) => !open)),
    [],
  )
  useShortcut(
    key("claude", ["mod+i"], m("dock.key"), () => setAskedClaude(true)),
    [],
  )
  useShortcut(
    // The launch dialog: it offers the try without writing when the kind does.
    key("dryRun", ["mod+alt+enter"], m("bench.dryRun"), () => {
      if (ready) launchOn.launch(launchOf(null, items), launchKinds)
    }),
    [ready, launchOf, launchKinds, items],
  )

  // `Esc` in the panel leaves it for the canvas, where the arrows go from card to card; there, it
  // closes the panel. `↵` on the canvas enters the panel of the card picked: not a shortcut of the
  // page, since on a button `↵` presses it.
  useEffect(() => {
    const side = panel.current
    const board = canvas.current
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      board?.focus()
    }
    const enter = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey) return
      if (event.key === "Escape") {
        setSelected(null)
        setJson(false)
        return
      }
      const on = event.target
      if (event.key !== "Enter") return
      if (on instanceof HTMLElement && on.closest("button, input, textarea, select")) return
      side?.querySelector<HTMLElement>("input, textarea, select, [role=combobox]")?.focus()
    }
    side?.addEventListener("keydown", leave)
    board?.addEventListener("keydown", enter)
    return () => {
      side?.removeEventListener("keydown", leave)
      board?.removeEventListener("keydown", enter)
    }
  }, [])

  // ——— The panel ———

  const stepNotes = (step: Step, total: number | null): ReactNode => {
    const fate = trying ? undefined : fates[step.id]
    const lines = [
      ...(step.kind === "event" ? [t("bench.eventForReal")] : []),
      ...(fate === undefined
        ? []
        : [t(fate.fate === "kept" ? "bench.fateKept" : `bench.why.${fate.why}`)]),
      ...(tried === null ? [t("bench.neverRun")] : []),
      ...(total === null ? [] : [t("bench.triesOne", { count: total })]),
    ]
    return lines.length === 0 ? null : (
      <div className="flex flex-col gap-1 text-small text-secondary">
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    )
  }

  const stepPanel = ({ step, at, within }: Placed) => {
    const stepKey = keyOfStep(present, step.id) ?? step.id
    const head = heads?.get(stepKey) ?? null
    const last = values.get(stepKey)
    const place = locate(present, step.id)
    const total = step.kind === "each" ? itemCountOf(head ?? undefined) : null
    const unknown =
      step.kind === "action" &&
      step.action !== "" &&
      !catalog.launchables.some((it) => subjectKey(it.subject) === step.action)
    const more: ReadonlyArray<MenuEntry> = [
      {
        key: "up",
        label: t("bench.moveUp"),
        icon: ArrowLeft,
        shortcut: "Alt+ArrowLeft",
        onSelect: () => change((now) => moveStep(now, step.id, "up")),
      },
      {
        key: "down",
        label: t("bench.moveDown"),
        icon: ArrowRight,
        shortcut: "Alt+ArrowRight",
        onSelect: () => change((now) => moveStep(now, step.id, "down")),
      },
      {
        key: "wrap",
        label: t("bench.wrap"),
        icon: Group,
        items: WRAPS.map((kind) => ({
          key: kind,
          label: t(`step.${kind}`),
          icon: lookOf(kind).icon,
          onSelect: () => change((now) => wrapIn(now, step.id, kind)),
        })),
      },
    ]
    return (
      <InspectorPanel
        label={t("editor.inspector")}
        look={lookOf(step.kind, step)}
        title={titleIn(step)}
        subtitle={step.id}
        onClose={() => pick(null)}
        actions={
          <>
            <Menu
              aria-label={t("editor.more")}
              align="end"
              items={more}
              trigger={<IconButton icon={Ellipsis} label={t("editor.more")} />}
            />
            <IconButton
              icon={Copy}
              label={t("editor.duplicate")}
              shortcut="Mod+D"
              onClick={() => duplicate(step.id)}
            />
            <IconButton
              icon={Trash2}
              label={t("editor.remove")}
              shortcut="Backspace"
              onClick={() => remove(step.id)}
            />
          </>
        }
      >
        {within.length === 0 ? null : (
          <nav
            aria-label={t("bench.within")}
            className="flex flex-wrap items-center gap-1 px-4 pt-2.5 text-small"
          >
            <span className="text-tertiary">{t("bench.within")}</span>
            {within.map((block) => (
              <Button
                key={block.id}
                variant="ghost"
                size="sm"
                icon={lookOf(block.kind).icon}
                onClick={() => pick(block.id)}
              >
                {titleIn(block)}
              </Button>
            ))}
          </nav>
        )}
        <Tabs
          value={tab}
          onChange={(next) => setTab(next === "try" ? "try" : "settings")}
          aria-label={titleIn(step)}
          className="flex min-h-0 flex-1 flex-col [&>[role=tablist]]:px-4 [&>[role=tablist]]:pt-2"
          items={[
            { value: "settings", label: t("editor.settings"), icon: SlidersHorizontal },
            { value: "try", label: t("editor.try"), icon: FlaskConical },
          ]}
        >
          <TabPanel value="settings" className="relative min-h-0 overflow-y-auto p-3">
            {unknown ? (
              <Banner
                tone="danger"
                className="mb-3"
                actions={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      change((now) =>
                        updateStep(now, step.id, (it) => ({ ...it, action: "" }) as Step),
                      )
                    }
                  >
                    {t("bench.pickAnother")}
                  </Button>
                }
              >
                {t("bench.unknownAction", { action: step.action })}
              </Banner>
            ) : null}
            {watchesUnfollowed(step, followed) ? (
              <Banner tone="warning" className="mb-3">
                {t("bench.notFollowed", { target: targetLabel })}
              </Banner>
            ) : null}
            <StepEditor
              key={step.id}
              document={present}
              step={step}
              catalog={catalog}
              onChange={(next) =>
                change((now) => updateStep(now, step.id, () => next), `step:${step.id}`)
              }
              onEdit={change}
              last={last?.values.inputs ?? null}
              read={read}
              issues={byCard.get(step.id) ?? []}
              at={at}
              bench={id}
              siblings={place === null ? [] : (stepsAt(present, place.slot) ?? [])}
            />
          </TabPanel>
          <TabPanel value="try" className="relative min-h-0 overflow-y-auto p-3">
            <StepTry
              notes={stepNotes(step, total)}
              head={last?.head ?? head}
              last={
                last === undefined
                  ? null
                  : { inputs: last.values.inputs ?? {}, outputs: last.values.outputs ?? {} }
              }
              actions={
                <div className="flex flex-wrap items-start gap-2">
                  {runButton(m("bench.runToHere"), launchOf(stepKey, items), "mod+enter")}
                  {total !== null && total > BENCH_ITEMS && tried !== null
                    ? runButton(
                        m("bench.runOthers", { count: total - BENCH_ITEMS }),
                        launchOf(null, null),
                      )
                    : null}
                </div>
              }
            />
          </TabPanel>
        </Tabs>
      </InspectorPanel>
    )
  }

  const side = json ? (
    <JsonPanel
      // Changed from elsewhere: the text is read again from the draft.
      key={history.past.length}
      document={present}
      onApply={(next) => {
        change(() => next)
        setApplied((count) => count + 1)
      }}
      onClose={() => setJson(false)}
    />
  ) : selected === START ? (
    <LaunchInspector
      bench={id}
      kept={made || dirty ? null : name}
      document={present}
      catalog={catalog}
      issues={byCard.get(START) ?? []}
      onChange={change}
      onClose={() => pick(null)}
    />
  ) : picked !== undefined ? (
    stepPanel(picked)
  ) : null

  // ——— Drawing ———

  const title = present.label.trim() === "" ? (name ?? t("editor.untitled")) : present.label
  useDocumentTitle(title)
  const empty = present.steps.length === 0
  const more: ReadonlyArray<MenuEntry> = [
    {
      key: "download",
      label: t("list.download"),
      icon: Download,
      onSelect: () =>
        downloadText(`${name ?? "workflow"}.json`, "application/json", printDocument(present)),
    },
    ...(name === null
      ? []
      : [
          {
            key: "duplicate",
            label: t("list.duplicate"),
            icon: Copy,
            onSelect: () => void copyIt(),
          },
          {
            key: "runs",
            label: t("list.runs"),
            icon: HistoryIcon,
            href: hrefOf(`/runs?action=${subjectKey({ kind: WORKFLOW_KIND, name })}`),
          },
        ]),
    ...(made
      ? [
          { type: "separator" as const, key: "danger" },
          {
            key: "discard",
            label: t("bench.discard"),
            icon: Trash2,
            tone: "danger" as const,
            onSelect: () => void throwAway(),
          },
        ]
      : []),
  ]

  return (
    <Page
      width="fill"
      header={
        <header className="flex flex-wrap items-center gap-2 page-corner-3 border-b border-subtle bg-surface py-2 pl-3">
          <IconButton icon={ArrowLeft} label={t("list.back")} href={hrefOf(listRoute())} />
          <h1 className="sr-only">{title}</h1>
          {/* The file's name gives its room first; the buttons go under it only when nothing else does. */}
          <div
            className={`flex flex-[1_1_14rem] items-center gap-2 ${made || name === null ? "min-w-80" : "min-w-0"}`}
          >
            <div className="w-56 min-w-32">
              <Input
                aria-label={t("editor.name")}
                size="sm"
                value={present.label}
                placeholder={name ?? t("editor.untitled")}
                onChange={(event) => {
                  const label = event.target.value
                  change((now) => ({ ...now, label }), "label")
                }}
              />
            </div>
            <code className="hidden max-w-56 min-w-0 truncate font-mono text-mono-sm text-tertiary xl:block">
              {name === null ? t("editor.new") : `workflows/${name}.json`}
            </code>
            {made || name === null ? (
              <span className="shrink-0 whitespace-nowrap">
                <DraftStatus state={made ? autosave.state : "unborn"} />
              </span>
            ) : null}
            {claudeWriting ? <ClaudeWriting /> : null}
          </div>
          <IconButton
            icon={Undo2}
            label={t("bench.undo")}
            shortcut="Mod+Z"
            disabled={history.past.length === 0}
            onClick={() => travel(undone)}
          />
          <IconButton
            icon={Redo2}
            label={t("bench.redo")}
            shortcut="Mod+Shift+Z"
            disabled={history.future.length === 0}
            onClick={() => travel(redone)}
          />
          <IssuesMenu
            ready={!empty}
            issues={[...byCard.entries()].flatMap(([card, list]) =>
              list.map((issue: Issue) => ({ issue, card, title: cardTitle(card) })),
            )}
            onPick={(card) => {
              setTab("settings")
              pick(card)
            }}
          />
          <IconButton
            icon={Braces}
            label={t("editor.json")}
            shortcut="Mod+Shift+J"
            pressed={json}
            onClick={() => setJson((open) => !open)}
          />
          <IconButton
            icon={Sparkles}
            label={t("editor.claude")}
            shortcut="Mod+I"
            onClick={() => setAskedClaude(true)}
          />
          <Menu
            aria-label={t("editor.more")}
            align="end"
            items={more}
            trigger={<IconButton icon={Ellipsis} label={t("editor.more")} />}
          />
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={Save}
              shortcut="Mod+S"
              showShortcut
              disabled={empty || (!made && name !== null)}
              onClick={() => void save()}
            >
              {t("bench.save")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Play}
              disabledReason={launchBlocked}
              onClick={() =>
                name !== null &&
                launchOn.launch(
                  { targets: [], subject: { kind: WORKFLOW_KIND, name } },
                  launchKinds,
                )
              }
            >
              {t("editor.launch")}
            </Button>
          </div>
        </header>
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {stale ? (
          <DraftConflictBanner
            onTakeTheirs={() => {
              if (entry?.document == null) return
              const theirs = entry.document
              setHistory((now) => pushed(now, theirs))
              setWritten(readAs(theirs, entry.digest))
            }}
            onKeepMine={() =>
              setWritten((now) =>
                now === null || entry === null ? now : readAs(now.document, entry.digest),
              )
            }
          />
        ) : null}
        {failure === null ? null : (
          <Banner tone="danger" variant="page">
            <strong>{t("bench.writeFailed")}</strong> <TextView text={failure} />
          </Banner>
        )}
        <SessionDock {...dock} startFolded className="min-h-0 flex-1">
          <div className="@container relative flex h-full min-h-0">
            <div ref={canvas} tabIndex={-1} className="relative min-w-0 flex-1 outline-none">
              <FlowCanvas
                mode="edit"
                label={t("bench.canvas")}
                nodes={flow.nodes}
                edges={flow.edges}
                frames={flow.frames}
                selected={selected === null ? [] : [selected]}
                onSelect={(ids) => pick(ids[0] ?? null)}
                palette={palette}
                onAdd={(type, _position, at) => add(type, at ?? exitAfter(present, selected))}
                addFrom={addFrom}
                onMoveTo={(card, line) => change((now) => moveToExit(now, card, line))}
                onDelete={(gone) => {
                  change((now) => gone.nodes.reduce(removeStep, now))
                  pick(null)
                }}
                flashed={flashed}
                overview={applied}
                foot={
                  <TryBar
                    empty={empty}
                    onPickRun={() => setPicking(true)}
                    recap={trying ? null : recapOf(present, fates)}
                    forgotten={forgotten}
                    estimate={bench?.estimateUsd ?? null}
                    trying={trying ? tried : null}
                    onStop={stopTry}
                    asks={
                      trying && tried !== null ? (
                        <div className="pointer-events-auto max-h-80 w-full max-w-xl overflow-y-auto rounded-xl border border-default bg-raised px-4 py-3 shadow-lg [&:not(:has(li))]:hidden">
                          <RunAsks run={tried} heads={heads} />
                        </div>
                      ) : null
                    }
                    run={runButton(m("bench.runAll"), launchOf(null, items), "mod+shift+enter")}
                  />
                }
              />
            </div>
            <div
              ref={panel}
              // Beside the canvas, which lays itself out in what is left; over it, whole, once that
              // would be nothing.
              className="shrink-0 empty:hidden @max-xl:absolute @max-xl:inset-0 @max-xl:z-20 @xl:[&>aside]:w-[440px]"
            >
              {side}
            </div>
          </div>
        </SessionDock>
      </div>
      {launchOn.dialog}
      <KeepDialog
        open={keeping}
        onOpenChange={setKeeping}
        bench={id}
        document={present}
        catalog={catalog}
        startsFrom={startsFrom === "" ? null : startsFrom}
        triedOn={target === undefined ? null : targetLabel}
        lastCostUsd={AsyncResult.isSuccess(run) ? (run.value.usage?.costUsd ?? null) : null}
        before={autosave.flush}
        onLeaving={onLeaving}
        onKept={(kept) => {
          setKeeping(false)
          navigate(workflowRoute(kept.name), { replace: true })
          host.toast({ tone: "success", title: keptTitle(kept) })
        }}
      />
      <RunPicker open={picking} onOpenChange={setPicking} />
      <ConfirmDialog
        open={stopping !== null}
        onOpenChange={(open) => {
          if (!open) setStopping(null)
        }}
        title={t("bench.trying")}
        body={t("bench.stopFirst")}
        confirmLabel={t("bench.stopTry")}
        onConfirm={async () => {
          const input = stopping
          if (input === null || !(await stopTry())) return
          setStopping(null)
          host.launch(input)
        }}
      />
    </Page>
  )
}
