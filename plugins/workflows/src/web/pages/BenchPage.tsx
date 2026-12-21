import {
  type CatalogSnapshot,
  type Issue,
  isEnded,
  issueText,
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
  Field,
  FlowCanvas,
  type FlowEdge,
  Input,
  Page,
  PageHeader,
  PageNotFound,
  Skeleton,
  SplitPane,
} from "@daive/sdk/ui"
import {
  BindingsEditor,
  ClaudeWriting,
  catalogAtom,
  causeTextOf,
  DraftConflictBanner,
  DraftStatus,
  hrefOf,
  type LaunchInput,
  navigate,
  type PageProps,
  runAtom,
  SessionDock,
  useAutosave,
  useDraftPage,
  useHost,
  useQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { FileQuestion, Plus, Square, Trash2 } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { BENCH_ITEMS, draftActionName } from "../../shared/bench.ts"
import { issuesOf } from "../../shared/check.ts"
import {
  allSteps,
  DEFAULT_BUDGET,
  STEP_KINDS,
  type Step,
  type StepKind,
  type WorkflowDocument,
} from "../../shared/document.ts"
import { type Ref, type Trusted, valueAt } from "../../shared/refs.ts"
import type { BenchState, From } from "../../shared/rpcs.ts"
import { templateOf } from "../../shared/templates.ts"
import { useAuthorDock, useAuthorWriting } from "../components/AuthorDock.tsx"
import { KeepDialog } from "../components/KeepDialog.tsx"
import { CARD_LOOKS } from "../components/looks.ts"
import { useCanvas } from "../components/RunPanel.tsx"
import { RunPicker } from "../components/RunPicker.tsx"
import { StepEditor } from "../components/StepEditor.tsx"
import {
  benchAtom,
  discardBenchAtom,
  keepBenchAtom,
  openBenchAtom,
  writeBenchAtom,
} from "../data/atoms.ts"
import {
  followedAtom,
  type RunHeads,
  runHeadsAtom,
  stepValuesAtom,
  stopRunAtom,
} from "../data/runs.ts"
import { changedSteps } from "../model/author.ts"
import {
  type Direction,
  insertOnLine,
  keyOfStep,
  nearestCard,
  recapOf,
  slotOfPlaceholder,
  watchesUnfollowed,
} from "../model/bench.ts"
import {
  type History,
  historyOf,
  insertAfter,
  locate,
  moveStep,
  newStep,
  pushed,
  redone,
  removeStep,
  type Slot,
  undone,
  updateStep,
} from "../model/edit.ts"
import { graphOf, itemCountOf, makeLayoutCache } from "../model/graph.ts"
import { benchRoute, listRoute, workflowRoute } from "../routes.ts"

/** The kind of action a workflow is launched as. */
const WORKFLOW_KIND = "workflow"

const EMPTY_DOCUMENT: WorkflowDocument = { version: 1, label: "", steps: [] }

/** Nothing is followed while the draft is not on disk yet. */
const notMade: Atom.Atom<AsyncResult.AsyncResult<BenchState, unknown>> = Atom.make(
  AsyncResult.initial<BenchState, unknown>(),
)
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

/** The issues of a document, by the step they are about (the deepest whose path holds them). */
const issuesByStep = (
  document: WorkflowDocument,
  issues: ReadonlyArray<Issue>,
): ReadonlyMap<string, ReadonlyArray<Issue>> => {
  const placed = allSteps(document.steps)
  const by = new Map<string, Array<Issue>>()
  for (const issue of issues) {
    const at = issue.at ?? ""
    let owner: string | null = null
    let depth = -1
    for (const one of placed) {
      if ((at === one.at || at.startsWith(`${one.at}.`)) && one.at.length > depth) {
        owner = one.step.id
        depth = one.at.length
      }
    }
    if (owner === null) continue
    by.set(owner, [...(by.get(owner) ?? []), issue])
  }
  return by
}

// ——— The page ———

/** A draft that is not here: kept, thrown away, or a link from elsewhere. */
const DraftGone = () => {
  const t = useT(WorkflowsMessages)
  return (
    <PageNotFound
      title={t("bench.goneTitle")}
      description={t("bench.goneDescription")}
      icon={FileQuestion}
      back={{ label: t("list.back"), href: hrefOf(listRoute()) }}
    />
  )
}

const Loading = () => {
  const t = useT(WorkflowsMessages)
  return (
    <Page header={<PageHeader title={t("page.new")} documentTitle={t("page.new")} />}>
      <div
        className="flex flex-col gap-4"
        role="status"
        aria-busy="true"
        aria-label={t("bench.loading")}
      >
        <Skeleton className="h-[360px] w-full rounded-xl" />
        <Skeleton className="h-6 w-1/2" />
      </div>
    </Page>
  )
}

/** The draft's file is not a workflow (Claude, or my editor, broke it): fix it or throw it away. */
const BrokenDraft = ({ id, file }: { readonly id: string; readonly file: string }) => {
  const t = useT(WorkflowsMessages)
  const discard = useAtomSet(discardBenchAtom, { mode: "promiseExit" })
  return (
    <Page
      header={
        <PageHeader
          title={t("page.new")}
          documentTitle={t("page.new")}
          breadcrumb={[{ label: t("page.title"), href: hrefOf(listRoute()) }]}
        />
      }
    >
      <Banner
        tone="danger"
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={Trash2}
            onClick={async () => {
              const exit = await discard({ payload: { id } })
              if (Exit.isSuccess(exit)) navigate(listRoute())
            }}
          >
            {t("bench.discard")}
          </Button>
        }
      >
        {t("bench.brokenDescription")} <code className="font-mono text-mono-sm">{file}</code>
      </Banner>
    </Page>
  )
}

/**
 * `/p/workflows/new` (`?template=<id>`) and `/p/workflows/b/:id` (`?claude=1`: Claude unfolded
 * beside it): the bench. « New » makes nothing as it opens: my first change, or my first message
 * to Claude, makes the draft, under the id it was shown with, and the page then has the draft's
 * own address. The bench of a workflow, of a run, of a template or of a copy is made by
 * `OpenBench` before it is opened.
 */
export const BenchPage = ({ params }: PageProps) => {
  const t = useT(WorkflowsMessages)
  const { id, start, onMade } = useDraftPage(params.id ?? null, benchRoute)
  // Made here: its file is followed once the page has its address, the editor staying as it is.
  const [made, setMade] = useState<string | null>(null)
  const result = useAtomValue(start === null ? benchAtom(id) : notMade)
  const catalog = useAtomValue(catalogAtom)
  const template = start?.get("template") ?? null
  const claude = useQuery().get("claude") === "1"
  const watched = AsyncResult.isSuccess(result) ? result.value : null
  const savedAs = watched?._tag === "Gone" ? watched.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(workflowRoute(savedAs), { replace: true })
  }, [savedAs])
  if (watched?._tag === "Gone") return savedAs === null ? <DraftGone /> : <Loading />
  if (watched === null && start === null && made !== id) {
    if (AsyncResult.isInitial(result)) return <Loading />
    const error = AsyncResult.isFailure(result)
      ? Option.getOrUndefined(Cause.findErrorOption(result.cause))
      : undefined
    if (error instanceof Refused) return <DraftGone />
    return (
      <Page header={<PageHeader title={t("page.new")} documentTitle={t("page.new")} />}>
        <Banner tone="danger">
          <strong>{t("bench.errorTitle")}</strong>{" "}
          {AsyncResult.isFailure(result) ? <TextView text={causeTextOf(result.cause)} /> : null}
        </Banner>
      </Page>
    )
  }
  if (!AsyncResult.isSuccess(catalog)) return <Loading />
  const bench = watched?._tag === "Bench" ? watched : null
  if (bench !== null && bench.entry.document === null) {
    return <BrokenDraft id={id} file={bench.entry.file} />
  }
  const fromTemplate = template === null ? undefined : templateOf(template)
  const from: From =
    fromTemplate === undefined ? { _tag: "Nothing" } : { _tag: "Template", id: fromTemplate.id }
  return (
    <Bench
      key={id}
      id={id}
      bench={bench}
      initial={bench?.entry.document ?? fromTemplate?.document ?? EMPTY_DOCUMENT}
      from={from}
      claude={claude}
      catalog={catalog.value}
      onMade={() => {
        setMade(id)
        onMade()
      }}
    />
  )
}

// ——— The bench ———

type Opened = Extract<BenchState, { _tag: "Bench" }>

interface BenchProps {
  readonly id: string
  /** What the server follows of it; `null` while it is not made (or not read yet, once made). */
  readonly bench: Opened | null
  readonly initial: WorkflowDocument
  readonly from: From
  /** Claude unfolded beside the bench as it opens (« Create with Claude »). */
  readonly claude: boolean
  readonly catalog: CatalogSnapshot
  readonly onMade: () => void
}

/** Where a new step goes: after a step, or first in a part of a block. */
type Adding = { readonly after: string | null; readonly slot?: Slot } | { readonly line: FlowEdge }

const Bench = ({ id, bench, initial, from, claude, catalog, onMade }: BenchProps) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const host = useHost()
  const [history, setHistory] = useState<History>(() => historyOf(initial))
  const present = history.present
  // What the file holds as I last wrote or read it; `null` while the draft is not made.
  const [saved, setSaved] = useState<{
    readonly document: WorkflowDocument
    readonly digest: string
  } | null>(() =>
    bench?.entry.document == null
      ? null
      : { document: bench.entry.document, digest: bench.entry.digest },
  )
  const [writing, setWriting] = useState(false)
  const [failure, setFailure] = useState<Text | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState<Adding | null>(null)
  const [keeping, setKeeping] = useState(false)
  const [picking, setPicking] = useState(false)
  const [flashed, setFlashed] = useState<{ ids: ReadonlyArray<string>; key: number } | null>(null)
  const panel = useRef<HTMLDivElement | null>(null)
  const canvas = useRef<HTMLDivElement | null>(null)

  const made = saved !== null
  const dirty = made ? !same(present, saved.document) : !same(present, initial)
  const entry = bench?.entry ?? null
  // The file changed, and not by a write of mine: Claude, or another tab.
  const foreign = entry !== null && saved !== null && entry.digest !== saved.digest && !writing
  const stale = foreign && dirty

  // Nothing of mine waits: the bench follows the file, the cards Claude changed flash.
  useEffect(() => {
    if (!foreign || dirty || entry?.document == null) return
    const next = entry.document
    setHistory((now) => pushed(now, next))
    setSaved({ document: next, digest: entry.digest })
    const changed = changedSteps(present, next)
    if (changed.length > 0) setFlashed((now) => ({ ids: changed, key: (now?.key ?? 0) + 1 }))
  }, [foreign, dirty, entry, present])

  const openBench = useAtomSet(openBenchAtom, { mode: "promiseExit" })
  const writeBench = useAtomSet(writeBenchAtom, { mode: "promiseExit" })
  /** Writes what the bench shows, making the draft first when it is not: why not, or `null`. */
  const write = async (): Promise<Text | null> => {
    if (!made) {
      const opened = await openBench({ payload: { id, from } })
      if (Exit.isFailure(opened)) return causeTextOf(opened.cause)
    }
    const document = present
    setWriting(true)
    const exit = await writeBench({
      payload: { id, document, base: saved?.digest ?? null },
    })
    setWriting(false)
    if (Exit.isFailure(exit)) return causeTextOf(exit.cause)
    setSaved({ document, digest: exit.value.digest })
    if (!made) onMade()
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

  // `⌘I` unfolds Claude beside the bench, as « Create with Claude » did as it opened.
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
  const beforeClaude = useCallback(
    async (): Promise<Text | null> => (madeRef.current ? null : writeRef.current()),
    [],
  )
  const dock = useAuthorDock(id, askedClaude, beforeClaude)
  const claudeWriting = useAuthorWriting(id)

  const change = useCallback((next: (now: WorkflowDocument) => WorkflowDocument) => {
    setHistory((now) => pushed(now, next(now.present)))
  }, [])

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
      allSteps(present.steps)
        .map(({ step }) => keyOfStep(present, step.id))
        .filter((key): key is string => key !== null),
    [present],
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
      const [name, ...rest] = ref.path
      const output = name === undefined ? undefined : outputs?.[name]
      return output === undefined
        ? null
        : { value: valueAt(output.value, rest), trust: output.trust }
    },
    [present, values, trace],
  )

  // ——— The canvas ———

  const issues = useMemo(
    () => issuesOf(draftActionName(id), present, catalog),
    [id, present, catalog],
  )
  const byStep = useMemo(() => issuesByStep(present, issues), [present, issues])
  const counts = useMemo(
    () => new Map([...byStep.entries()].map(([step, list]) => [step, list.length])),
    [byStep],
  )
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
  // A wait on the target's state can only watch a target its kind reads: the bench says so first.
  const followed = useAtomValue(target === undefined ? unknownFollowed : followedAtom(target))
  const targetLabel =
    target === undefined
      ? ""
      : ((AsyncResult.isSuccess(run)
          ? Object.values(run.value.targets)
              .flat()
              .find((one) => one.kind === target.kind && one.id === target.id)?.label
          : undefined) ?? target.id)
  const edit = useMemo(() => ({ issues: counts }), [counts])
  const flow = useCanvas(
    graph,
    target === undefined ? t("run.start") : t("bench.on", { target: target.id }),
    edit,
  )

  // ——— What runs ———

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
  const ready = made && !dirty && !writing && issues.length === 0
  const [stopping, setStopping] = useState<LaunchInput | null>(null)
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })

  /**
   * A try's button: the core's `LaunchButton` (it says on what and what is kept); while a try of
   * this draft runs, it first offers to stop it; while what I typed is not written, it waits.
   */
  const runButton = (label: Text, input: LaunchInput, shortcut?: string) =>
    !ready ? (
      <Button
        variant="secondary"
        disabled
        title={issues[0] === undefined ? undefined : text(issueText(issues[0]))}
      >
        {text(label)}
      </Button>
    ) : trying ? (
      <Button variant="secondary" icon={Square} onClick={() => setStopping(input)}>
        {text(label)}
      </Button>
    ) : (
      <host.LaunchButton
        input={input}
        label={label}
        {...(shortcut === undefined ? {} : { shortcut })}
      />
    )

  // ——— Keeping ———

  const keep = useAtomSet(keepBenchAtom, { mode: "promiseExit" })
  const save = async () => {
    if (bench?.of == null) {
      setKeeping(true)
      return
    }
    if (!(await autosave.flush())) return
    const exit = await keep({ payload: { id, name: bench.of, label: present.label, ask: [] } })
    if (Exit.isFailure(exit)) {
      host.toast({ tone: "danger", title: WorkflowsMessages.text("bench.keepFailed") })
    }
  }

  // ——— The keys ———

  const selectedStep =
    selected === null
      ? null
      : (allSteps(present.steps).find(({ step }) => step.id === selected) ?? null)
  const group = WorkflowsMessages.text("bench.keys")
  const go = (direction: Direction) => () =>
    setSelected((now) => nearestCard(graph.nodes, now, direction))
  useShortcut(
    {
      id: "workflows.bench.left",
      keys: ["arrowleft"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.keyLeft"),
      run: go("left"),
    },
    [graph],
  )
  useShortcut(
    {
      id: "workflows.bench.right",
      keys: ["arrowright"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.keyRight"),
      run: go("right"),
    },
    [graph],
  )
  useShortcut(
    {
      id: "workflows.bench.up",
      keys: ["arrowup"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.keyUp"),
      run: go("up"),
    },
    [graph],
  )
  useShortcut(
    {
      id: "workflows.bench.down",
      keys: ["arrowdown"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.keyDown"),
      run: go("down"),
    },
    [graph],
  )
  useShortcut(
    {
      id: "workflows.bench.add",
      keys: ["t"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.keyAdd"),
      run: () => setAdding({ after: selectedStep?.step.id ?? present.steps.at(-1)?.id ?? null }),
    },
    [selectedStep, present],
  )
  useShortcut(
    {
      id: "workflows.bench.moveUp",
      keys: ["alt+arrowup"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.moveUp"),
      run: () => selected !== null && change((now) => moveStep(now, selected, "up")),
    },
    [selected, change],
  )
  useShortcut(
    {
      id: "workflows.bench.moveDown",
      keys: ["alt+arrowdown"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.moveDown"),
      run: () => selected !== null && change((now) => moveStep(now, selected, "down")),
    },
    [selected, change],
  )
  useShortcut(
    {
      id: "workflows.bench.remove",
      keys: ["backspace", "delete"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.keyRemove"),
      run: () => {
        // A key of the panel's own buttons is not about the card.
        if (selectedStep === null || panel.current?.contains(document.activeElement) === true)
          return
        change((now) => removeStep(now, selectedStep.step.id))
        setSelected(null)
      },
    },
    [selectedStep, change],
  )
  useShortcut(
    {
      id: "workflows.bench.undo",
      keys: ["mod+z"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.undo"),
      run: () => setHistory(undone),
    },
    [],
  )
  useShortcut(
    {
      id: "workflows.bench.redo",
      keys: ["mod+shift+z"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.redo"),
      run: () => setHistory(redone),
    },
    [],
  )
  useShortcut(
    {
      id: "workflows.bench.save",
      keys: ["mod+s"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.save"),
      run: () => void save(),
    },
    [bench, present, autosave.flush],
  )
  useShortcut(
    {
      id: "workflows.bench.claude",
      keys: ["mod+i"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("dock.key"),
      run: () => setAskedClaude(true),
    },
    [],
  )
  useShortcut(
    {
      id: "workflows.bench.dryRun",
      keys: ["mod+alt+enter"],
      scope: "editor",
      group,
      label: WorkflowsMessages.text("bench.dryRun"),
      // The launch dialog: it offers the try without writing (spec 21) when the kind does.
      run: () => ready && host.launch(launchOf(null, BENCH_ITEMS)),
    },
    [ready, launchOf],
  )

  // ——— Adding ———

  const add = (kind: StepKind) => {
    if (adding === null) return
    const step = newStep(present, kind)
    change((now) =>
      "line" in adding
        ? insertOnLine(now, adding.line, step)
        : insertAfter(now, adding.after, step, adding.slot),
    )
    setAdding(null)
    setSelected(step.id)
  }

  // `Esc` in the panel leaves it for the canvas, where the arrows go from card to card.
  useEffect(() => {
    const element = panel.current
    if (element === null) return
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return
      event.preventDefault()
      ;(document.activeElement as HTMLElement | null)?.blur()
      canvas.current?.focus()
    }
    element.addEventListener("keydown", leave)
    // `↵` on the canvas enters the panel of the card chosen. Not a shortcut of the page: on a
    // button, `↵` presses it.
    const board = canvas.current
    const enter = (event: KeyboardEvent) => {
      const target = event.target
      if (event.key !== "Enter" || event.defaultPrevented || event.metaKey || event.ctrlKey) return
      if (target instanceof HTMLElement && target.closest("button, input, textarea, select")) return
      element
        .querySelector<HTMLElement>("input, textarea, select, [role=combobox], button")
        ?.focus()
    }
    board?.addEventListener("keydown", enter)
    return () => {
      element.removeEventListener("keydown", leave)
      board?.removeEventListener("keydown", enter)
    }
  }, [])

  // ——— Drawing ———

  const recap = recapOf(present, fates)
  const selectedKey = selectedStep === null ? null : keyOfStep(present, selectedStep.step.id)
  const last = selectedKey === null ? undefined : values.get(selectedKey)
  const label = present.label.trim() === "" ? t("page.new") : present.label
  const estimate = bench?.estimateUsd ?? null
  const placeholder = selected === null ? null : slotOfPlaceholder(selected)

  const stepPanel = (one: { readonly step: Step; readonly within: ReadonlyArray<Step> }) => {
    const { step } = one
    const key = keyOfStep(present, step.id) ?? step.id
    const head = heads?.get(key)
    const unknown =
      step.kind === "action" &&
      step.action !== "" &&
      !catalog.launchables.some((it) => subjectKey(it.subject) === step.action)
    const siblings = (() => {
      const at = locate(present, step.id)
      if (at === null) return []
      return at.slot.block === null
        ? present.steps
        : allSteps(present.steps)
            .map(({ step: s }) => s)
            .filter(
              (s) =>
                locate(present, s.id)?.slot.block === at.slot.block &&
                locate(present, s.id)?.slot.part === at.slot.part,
            )
    })()
    const total = step.kind === "each" ? itemCountOf(head) : null
    const notes: ReactNode = (
      <>
        {unknown ? (
          <Banner
            tone="danger"
            actions={
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  change((now) => updateStep(now, step.id, (it) => ({ ...it, action: "" }) as Step))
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
          <Banner tone="warning">{t("bench.notFollowed", { target: targetLabel })}</Banner>
        ) : null}
        {head?.error == null ? null : (
          <Banner tone="danger">
            <TextView text={head.error} />
          </Banner>
        )}
        {tried === null || last !== undefined || trying ? null : (
          <p className="text-small text-secondary">{t("bench.neverRun")}</p>
        )}
        {total === null ? null : (
          <p className="text-small text-secondary">{t("bench.triesOne", { count: total })}</p>
        )}
      </>
    )
    return (
      <StepEditor
        key={step.id}
        document={present}
        step={step}
        catalog={catalog}
        onChange={(next) => change((now) => updateStep(now, step.id, () => next))}
        last={
          last === undefined
            ? null
            : {
                head: last.head,
                inputs: last.values.inputs ?? {},
                outputs: last.values.outputs ?? {},
              }
        }
        read={read}
        issues={(byStep.get(step.id) ?? []).map(issueText)}
        within={one.within}
        siblings={siblings}
        onOpen={setSelected}
        onAddInside={(part) => setAdding({ after: null, slot: { block: step.id, part } })}
        notes={notes}
        actions={
          <div className="flex flex-wrap gap-2">
            {runButton(
              WorkflowsMessages.text("bench.runToHere"),
              launchOf(key, BENCH_ITEMS),
              "mod+enter",
            )}
            {total !== null && total > BENCH_ITEMS && tried !== null
              ? runButton(
                  WorkflowsMessages.text("bench.runOthers", { count: total - BENCH_ITEMS }),
                  launchOf(null, null),
                )
              : null}
          </div>
        }
      />
    )
  }

  const workflowPanel = (
    <div className="flex flex-col gap-4">
      <Field label={t("bench.label")}>
        {(ids) => (
          <Input
            id={ids.id}
            value={present.label}
            onChange={(event) => {
              const value = event.target.value
              change((now) => ({ ...now, label: value }))
            }}
          />
        )}
      </Field>
      <Field label={t("bench.description")}>
        {(ids) => (
          <Input
            id={ids.id}
            value={present.description ?? ""}
            onChange={(event) => {
              const value = event.target.value
              change(({ description: _description, ...rest }) =>
                value === "" ? rest : { ...rest, description: value },
              )
            }}
          />
        )}
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-small font-medium text-secondary">{t("bench.startsFrom")}</span>
        <BindingsEditor
          bindings={present.bindings ?? []}
          inputs={present.inputs ?? []}
          kinds={catalog.targetKinds}
          onChange={(bindings) =>
            change(({ bindings: _bindings, ...rest }) =>
              bindings.length === 0 ? rest : { ...rest, bindings },
            )
          }
          sentence={(kind) => kind}
        />
      </div>
      <Field label={t("bench.budget")}>
        {(ids) => (
          <Input
            id={ids.id}
            type="number"
            min={1}
            max={100}
            value={present.budget ?? DEFAULT_BUDGET}
            onChange={(event) => {
              const value = Math.min(100, Math.max(1, Number(event.target.value) || DEFAULT_BUDGET))
              change(({ budget: _budget, ...rest }) =>
                value === DEFAULT_BUDGET ? rest : { ...rest, budget: value },
              )
            }}
          />
        )}
      </Field>
      <p className="text-small text-secondary">{t("bench.selectStep")}</p>
    </div>
  )

  const adder =
    adding === null ? null : (
      <section aria-label={t("bench.addStep")} className="flex flex-col gap-2">
        <h3 className="text-small font-medium text-primary">{t("bench.addStep")}</h3>
        <div className="grid grid-cols-2 gap-2">
          {STEP_KINDS.map((kind, index) => (
            <Button
              key={kind}
              variant="secondary"
              icon={CARD_LOOKS[kind].icon}
              autoFocus={index === 0}
              onClick={() => add(kind)}
            >
              {text(WorkflowsMessages.text(`step.${kind}`))}
            </Button>
          ))}
        </div>
        <Button variant="ghost" size="sm" onClick={() => setAdding(null)}>
          {t("keep.cancel")}
        </Button>
      </section>
    )

  const side = (
    <div ref={panel} className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
      {adder ??
        (selectedStep !== null ? (
          stepPanel(selectedStep)
        ) : placeholder !== null ? (
          <Button
            variant="secondary"
            icon={Plus}
            onClick={() => setAdding({ after: null, slot: placeholder })}
          >
            {t("bench.addHere")}
          </Button>
        ) : (
          workflowPanel
        ))}
    </div>
  )

  const empty = present.steps.length === 0
  const body = (
    <div ref={canvas} tabIndex={-1} className="flex h-full min-h-0 flex-col gap-2 p-4 outline-none">
      {empty ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-default p-8 text-center">
          <p className="text-body text-secondary">{t("bench.empty")}</p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setPicking(true)}>
              {t("list.pickRun")}
            </Button>
            <Button
              variant="primary"
              icon={Plus}
              shortcut="t"
              showShortcut
              onClick={() => setAdding({ after: null })}
            >
              {t("bench.addStep")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="min-h-[320px] flex-1 overflow-hidden rounded-xl border border-default">
          <FlowCanvas
            mode="edit"
            label={t("bench.canvas")}
            nodes={flow.nodes}
            edges={flow.edges}
            frames={flow.frames}
            selected={selected === null ? [] : [selected]}
            onSelect={(ids) => {
              setAdding(null)
              setSelected(ids[0] ?? null)
            }}
            onInsert={(edge) => setAdding({ line: edge })}
            onMoveTo={(node, edge) => {
              const step = allSteps(present.steps).find((one) => one.step.id === node)?.step
              if (step === undefined) return
              change((now) => insertOnLine(removeStep(now, node), edge, step))
            }}
            onDelete={(removed) => {
              change((now) => removed.nodes.reduce((doc, node) => removeStep(doc, node), now))
              setSelected(null)
            }}
            flashed={flashed}
          />
        </div>
      )}
      <div className="flex flex-col gap-0.5 text-small text-secondary" aria-live="polite">
        {forgotten ? <p>{t("bench.forgotten")}</p> : null}
        {recap.changed === null ? null : (
          <p>
            {t("bench.changing", {
              step: recap.changed.label ?? recap.changed.id,
              count: recap.after,
            })}
          </p>
        )}
        {recap.kept === null ? null : (
          <p>
            {t("bench.kept", { step: recap.kept.label ?? recap.kept.id })}{" "}
            {recap.filesStay ? t("bench.filesStay") : null}
          </p>
        )}
      </div>
    </div>
  )

  return (
    <Page
      width="fill"
      header={
        <PageHeader
          title={label}
          documentTitle={label}
          sticky={false}
          breadcrumb={[{ label: t("page.title"), href: hrefOf(listRoute()) }]}
          status={
            <span className="flex items-center gap-3">
              <DraftStatus state={made ? autosave.state : "unborn"} />
              {claudeWriting ? <ClaudeWriting /> : null}
            </span>
          }
          chips={target === undefined ? null : <host.TargetChip target={target} />}
          actions={
            <div className="flex items-center gap-2">
              {estimate === null ? null : (
                <span className="text-small tabular-nums text-secondary">
                  {t("bench.estimate", { amount: estimate })}
                </span>
              )}
              {runButton(
                WorkflowsMessages.text("bench.runAll"),
                launchOf(null, BENCH_ITEMS),
                "mod+shift+enter",
              )}
              <Button variant="primary" shortcut="mod+s" showShortcut onClick={() => void save()}>
                {t("bench.save")}
              </Button>
            </div>
          }
        />
      }
    >
      <SessionDock {...dock} className="min-h-0 flex-1">
        <div className="flex h-full min-h-0 flex-col gap-3">
          {stale ? (
            <DraftConflictBanner
              onTakeTheirs={() => {
                if (entry?.document == null) return
                const theirs = entry.document
                setHistory((now) => pushed(now, theirs))
                setSaved({ document: theirs, digest: entry.digest })
              }}
              onKeepMine={() =>
                setSaved((now) =>
                  now === null || entry === null ? now : { ...now, digest: entry.digest },
                )
              }
            />
          ) : null}
          {failure === null ? null : (
            <Banner tone="danger">
              <strong>{t("bench.writeFailed")}</strong> <TextView text={failure} />
            </Banner>
          )}
          <SplitPane
            id="workflows.bench"
            className="min-h-[480px] flex-1"
            panes={[
              { id: "canvas", min: 360, default: "fill", children: body },
              {
                id: "panel",
                label: t("bench.step"),
                min: 300,
                max: 640,
                default: 400,
                children: side,
              },
            ]}
          />
        </div>
      </SessionDock>
      <KeepDialog
        open={keeping}
        onOpenChange={setKeeping}
        bench={id}
        document={present}
        catalog={catalog}
        startsFrom={
          (present.bindings ?? []).length === 0
            ? null
            : [...new Set((present.bindings ?? []).map((one) => one.kind))]
                .map((kind) => {
                  const info = catalog.targetKinds.find((it) => it.kind === kind)
                  return info === undefined ? kind : text(info.label)
                })
                .join(", ")
        }
        triedOn={target === undefined ? null : target.id}
        lastCostUsd={AsyncResult.isSuccess(run) ? (run.value.usage?.costUsd ?? null) : null}
        before={autosave.flush}
        onKept={() => setKeeping(false)}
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
          if (tried === null || input === null) return
          const exit = await stop({ payload: { id: tried } })
          if (Exit.isFailure(exit)) {
            host.toast({ tone: "danger", title: WorkflowsMessages.text("bench.stopFailed") })
            return
          }
          setStopping(null)
          host.launch(input)
        }}
      />
    </Page>
  )
}
