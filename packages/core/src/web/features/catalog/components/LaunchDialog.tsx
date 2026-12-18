import {
  bindingFor,
  type CatalogSnapshot,
  type Choices,
  issueText,
  type Launchable,
  LaunchRefused,
  labelOn,
  launchableIn,
  type MenuContext,
  opensSessionOf,
  pageField,
  plan as planLaunch,
  QueueMessages,
  type ReadState,
  type RunStart,
  readKeyOf,
  type Subject,
  sessionPolicyOf,
  subjectKey,
  type TargetLookup,
  type TargetRef,
  type TargetSnapshot,
  type Text,
  Value,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  CopyButton,
  Dialog,
  Disclosure,
  Dot,
  EmptyState,
  IconButton,
  type LucideIcon,
  Menu,
  MiddleTruncate,
  RadioGroup,
  SchemaFields,
  Select,
  SkeletonText,
  serverNow,
  toast,
} from "@daive/sdk/ui"
import {
  failureTextOf,
  hrefOf,
  type LaunchInput,
  navigate,
  PluginBoundary,
  useActionLooks,
  usePageContext,
  usePath,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  FolderPlus,
  Hourglass,
  Play,
  Quote,
  ShieldMinus,
  TriangleAlert,
  Zap,
} from "lucide-react"
import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { StartAnywayDialog } from "../../runs/index.ts"
import {
  holderRunAtom,
  launchAtom,
  launchQueueAtom,
  launchReadsAtom,
  pageOfRunAtom,
  refsKey,
  sessionOfRunAtom,
  targetsAtom,
} from "../data/catalog.ts"
import { lastWorkspace, rememberWorkspace } from "../data/lastWorkspace.ts"
import { closeLaunch, useLaunchInput } from "../data/launchStore.ts"
import { useMenuContext, useTargets } from "../data/useCatalog.ts"
import { CatalogWebMessages } from "../messages.ts"
import {
  actionableNeeds,
  actionDefOf,
  besidesFooter,
  choicesOf,
  definitionIssuesOf,
  fieldIssuesOf,
  firstWorkspaceOf,
  kindLabelOf,
  needTexts,
  opensPage,
  opensSession,
  outsideInputsOf,
  picksWorkspace,
  placementOf,
  type QueueStart,
  queueStartOf,
  type Readiness,
  readinessOf,
  readsToStart,
  routeAfterLaunch,
  sessionNamePlaceholder,
  valuesOf,
  workspaceOptions,
} from "../model/launchModel.ts"
import { menuOf, snapshotsOf } from "../model/menuModel.ts"
import { LaunchTargets } from "./LaunchTargets.tsx"
import { fieldsOf } from "./launchFields.ts"
import { SubjectTile } from "./SubjectLook.tsx"

const isValue = Schema.is(Value)

/** Whether a field of the form holds something (what it holds is not said). */
const isFilled = (value: unknown) =>
  value !== null &&
  value !== undefined &&
  value !== "" &&
  !(Array.isArray(value) && value.length === 0)

/** The refusal of `Launch`, when that is what failed. */
const refusalOf = (exit: Exit.Exit<unknown, unknown>): LaunchRefused | null => {
  if (Exit.isSuccess(exit)) return null
  const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
  return error instanceof LaunchRefused ? error : null
}

/** The actions offered on these targets, for a dialog opened without one. */
const SubjectPicker = ({
  snapshots,
  context,
  onPick,
}: {
  readonly snapshots: ReadonlyArray<TargetSnapshot>
  readonly context: MenuContext
  readonly onPick: (subject: Subject) => void
}) => {
  const t = useT(CatalogWebMessages)
  const state = menuOf(
    snapshots.map((snapshot) => ({ _tag: "Found", snapshot })),
    context,
  )
  const items =
    state._tag === "Ready"
      ? [...state.menu.recommended, ...state.menu.groups.flatMap((group) => group.items)].filter(
          (item, index, all) =>
            all.findIndex((one) => subjectKey(one.subject) === subjectKey(item.subject)) === index,
        )
      : []
  if (items.length === 0) return <EmptyState icon={Zap} size="section" title={t("noActions")} />
  return (
    <RadioGroup
      aria-label={t("pickAction")}
      variant="cards"
      value={null}
      onChange={(key) => {
        const item = items.find((one) => subjectKey(one.subject) === key)
        if (item !== undefined) onPick(item.subject)
      }}
      options={items.map((item) => ({
        value: subjectKey(item.subject),
        label: <TextView text={item.label} />,
        ...(item.enabled ? {} : { disabledReason: " " }),
      }))}
    />
  )
}

/** The footer's line: ready, what is missing, or why it cannot launch; never by color alone. */
/**
 * When a ready launch would start, as the queue sees it now: at once, after the run that holds its
 * target or folder (a link to it), around a time at its place in Up next, or at its place.
 */
const QueueStartText = ({ start }: { readonly start: QueueStart }) => {
  const t = useT(CatalogWebMessages)
  const show = useText()
  const read = useAtomValue(holderRunAtom(start._tag === "After" ? start.run : null))
  switch (start._tag) {
    case "Now":
      return <>{t("queue.startsNow")}</>
    case "Around":
      return <>{t("queue.startsAround", { at: start.at, position: start.position })}</>
    case "InLine":
      return <>{t("queue.inLine", { position: start.position })}</>
    case "After": {
      const holder = AsyncResult.isSuccess(read) ? read.value : undefined
      const action = holder === undefined ? null : show(holder.label)
      const [target] = holder === undefined ? [] : Object.values(holder.targets).flat()
      const sentence =
        action === null
          ? t("queue.afterAnother")
          : start.folder !== null
            ? t("queue.afterFolder", { action, folder: start.folder })
            : target === undefined
              ? t("queue.afterIts", { action })
              : t("queue.after", { action, target: target.label })
      return (
        <a
          href={hrefOf(`/runs/${start.run}`)}
          onClick={() => closeLaunch()}
          className="min-w-0 truncate underline-offset-2 hover:underline"
        >
          {sentence}
        </a>
      )
    }
  }
}

const ReadinessLine = ({
  readiness,
  start,
}: {
  readonly readiness: Readiness
  /** When it would start, once the queue is read. */
  readonly start: QueueStart | null
}) => {
  const t = useT(CatalogWebMessages)
  const show = useText()
  switch (readiness._tag) {
    case "Ready":
      return (
        <span
          className={`flex min-w-0 items-center gap-1.5 ${start === null || start._tag === "Now" || start._tag === "Around" ? "text-success" : "text-waiting"}`}
          data-testid="launch-readiness"
        >
          {start === null || start._tag === "Now" || start._tag === "Around" ? (
            <CircleCheck aria-hidden className="size-4 shrink-0" />
          ) : (
            <Hourglass aria-hidden className="size-4 shrink-0" />
          )}
          {start === null ? t("ready") : <QueueStartText start={start} />}
        </span>
      )
    case "Missing":
      return (
        <span className="flex items-center gap-1.5 text-waiting" data-testid="launch-readiness">
          <CircleDashed aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 truncate">
            {t("missing", { items: readiness.items.map(show).join(" · ") })}
          </span>
        </span>
      )
    case "Blocked":
      return (
        <span className="flex items-center gap-1.5 text-waiting" data-testid="launch-readiness">
          <CircleAlert aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 truncate">
            <TextView text={readiness.reason} />
          </span>
        </span>
      )
  }
}

/** "What will run": the kind's own preview of the action, when its plugin draws one. */
const WhatRuns = ({
  launchable,
  plan,
}: {
  readonly launchable: Launchable
  readonly plan: ReturnType<typeof planLaunch>
}) => {
  const t = useT(CatalogWebMessages)
  const look = useActionLooks().get(launchable.subject.kind)
  const Preview = look?.value.Preview
  if (look === undefined || Preview === undefined) return null
  return (
    <Disclosure title={t("whatRuns")} defaultOpen>
      <div className="pt-2" data-testid="launch-preview">
        <PluginBoundary plugin={look.plugin}>
          <Preview def={actionDefOf(launchable)} plan={plan} />
        </PluginBoundary>
      </div>
    </Disclosure>
  )
}

/** One line to mind, with its icon: what it acts on, what it reads. */
const Note = ({
  children,
  icon: Icon = TriangleAlert,
}: {
  readonly children: ReactNode
  readonly icon?: LucideIcon
}) => (
  <p className="flex items-start gap-1.5 pt-1 text-small text-warning">
    <Icon aria-hidden className="mt-px size-3.5 shrink-0" />
    <span>{children}</span>
  </p>
)

/** The workspace a dialog opened on no target launches from, picked in the dialog. */
interface WorkspacePick {
  readonly value: string | null
  readonly workspaces: ReadonlyArray<Workspace>
  readonly onChange: (workspace: string) => void
}

/** The body of the dialog once the action, its targets and the catalog are known. */
const LaunchForm = ({
  launchable,
  snapshots,
  catalog,
  context,
  choices,
  setChoices,
  pick,
  onRefresh,
  after,
}: {
  readonly launchable: Launchable
  readonly snapshots: ReadonlyArray<TargetSnapshot>
  readonly catalog: CatalogSnapshot
  readonly context: MenuContext
  /** What I chose and typed: kept by the dialog, so that picking a workspace keeps it. */
  readonly choices: Choices
  readonly setChoices: Dispatch<SetStateAction<Choices>>
  readonly pick: WorkspacePick | null
  readonly onRefresh: () => void
  /** `LaunchInput.after`. */
  readonly after: LaunchInput["after"]
}) => {
  const t = useT(CatalogWebMessages)
  const show = useText()
  const f = useFormatters()
  const [reads, setReads] = useState<Readonly<Record<string, ReadState>>>({})
  const [refused, setRefused] = useState<Text | null>(null)
  // The run a refusal names: the same action already waits in the queue on this target.
  const [refusedRun, setRefusedRun] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const readMany = useAtomSet(launchReadsAtom, { mode: "promiseExit" })
  const start = useAtomSet(launchAtom, { mode: "promiseExit" })
  const sessionOf = useAtomSet(sessionOfRunAtom, { mode: "promiseExit" })
  const pageOf = useAtomSet(pageOfRunAtom, { mode: "promiseExit" })
  // The queue as it is now: when the launch would start, said in the footer.
  const queueRead = useAtomValue(launchQueueAtom)
  const queueView = AsyncResult.isSuccess(queueRead) ? queueRead.value : null

  const planned = useMemo(
    () =>
      planLaunch({
        launchable,
        targets: snapshots,
        kinds: context.kinds,
        workspaces: context.workspaces,
        reads,
        choices,
      }),
    [launchable, snapshots, context, reads, choices],
  )

  // The reads the plan asks for: each once, marked pending until the server answers.
  useEffect(() => {
    const wanted = readsToStart(planned, reads)
    if (wanted.length === 0) return
    setReads((known) => ({
      ...known,
      ...Object.fromEntries(wanted.map((one) => [readKeyOf(one), { _tag: "Pending" } as const])),
    }))
    void readMany({ payload: { reads: wanted } }).then((exit) => {
      const failed: ReadState = {
        _tag: "Failed",
        reason: failureTextOf(exit) ?? CatalogWebMessages.text("readFailed"),
      }
      setReads((known) => ({
        ...known,
        ...(Exit.isSuccess(exit)
          ? Object.fromEntries(exit.value.map((result) => [result.key, result.state]))
          : Object.fromEntries(wanted.map((one) => [readKeyOf(one), failed]))),
      }))
    })
  }, [planned, reads, readMany])

  const session = opensSession(launchable.subject)
  // A session I leave unnamed takes its folder's name: the field shows it.
  const unnamed = sessionNamePlaceholder(launchable.subject, planned.placement)
  const fieldLabel = (kind: string, field: string) =>
    catalog.targetKinds.find((one) => one.kind === kind)?.fields.find((one) => one.name === field)
      ?.label ?? null
  const [onlyTarget] = snapshots.length === 1 ? snapshots : []
  const binding = onlyTarget === undefined ? undefined : bindingFor(launchable, onlyTarget.ref.kind)
  // Why a field has its value, from the target ("The branch of the issue that blocks it").
  const hintOf = (input: string): Text | undefined => {
    const source = binding?.inputs?.[input]
    return source?.from === "target" && source.field !== undefined
      ? onlyTarget?.hints?.[source.field]
      : undefined
  }
  const fields = fieldsOf(launchable, planned, snapshots, reads, fieldLabel).map((field) => {
    const named =
      unnamed !== null && field.name === "name" && field.kind === "text"
        ? { ...field, placeholder: unnamed }
        : field
    const hint = hintOf(field.name)
    return hint === undefined ? named : { ...named, help: hint }
  })
  const values = valuesOf(planned)
  // What the kinds of its targets let a session use: shown, and warned about.
  const policy = sessionPolicyOf(
    catalog.targetKinds,
    snapshots.map((one) => one.ref.kind),
  )
  const placed = placementOf(planned.placement, context.workspaces)
  // A session names its workspace's folder: its preview says the worktree it makes in it.
  const workspaceFolder = session
    ? context.workspaces.find((one) => one.id === planned.placement?.workspace)?.path
    : undefined
  const where =
    placed === null || workspaceFolder === undefined ? placed : { ...placed, path: workspaceFolder }
  const pickWorkspace = planned.needs.find((need) => need._tag === "Workspace")
  const shown = needTexts(actionableNeeds(planned.needs, pick !== null), launchable, catalog)
  const readiness = readinessOf(planned, launchable, catalog)
  // A session I open starts at once; any other run takes its place in the queue.
  const placement = planned.placement
  const plannedTargets = planned.request?.targets ?? null
  const queueStart = useMemo<QueueStart | null>(
    () =>
      session
        ? { _tag: "Now" }
        : queueView === null || placement === null || plannedTargets === null
          ? null
          : queueStartOf(
              queueView,
              launchable,
              placement,
              plannedTargets,
              serverNow(),
              opensSessionOf(catalog.actionKinds, launchable.subject.kind),
            ),
    [session, queueView, placement, plannedTargets, launchable, catalog],
  )
  // In the page context: what launches on what, which fields there are and whether each is
  // filled, never what was typed in them.
  usePageContext({
    owner: "core",
    kind: "launch",
    fields: {
      action: pageField.technical(subjectKey(launchable.subject)),
      targets: pageField.reference(snapshots.map((snapshot) => snapshot.label)),
      fields: pageField.technical(planned.inputs.map((input) => input.name)),
      filled: pageField.technical(
        planned.inputs.filter((input) => isFilled(input.value)).map((input) => input.name),
      ),
      readiness: pageField.technical(readiness._tag),
      busy: pageField.technical(busy),
    },
  })
  const sentences = besidesFooter(shown, readiness)
  // It waits for a target I have not given: "Where" cannot be said yet, and not "once filled".
  const waitsForTarget = planned.needs.some(
    (need) => need._tag === "Target" && need.kind !== WORKSPACE_KIND,
  )
  // "Fix CI": the action; what it runs on is said once, under it.
  const title = show(labelOn(launchable, onlyTarget))

  // The run that holds what it would take, read for the risk Start now says.
  const holderRead = useAtomValue(
    holderRunAtom(queueStart?._tag === "After" ? queueStart.run : null),
  )
  // Start now past a folder or a target another family holds: the risk, said before it launches.
  const [asking, setAsking] = useState<Text | null>(null)
  const riskOf = (): Text | null => {
    if (queueStart?._tag !== "After") return null
    const action = show(
      AsyncResult.isSuccess(holderRead) ? holderRead.value.label : launchable.label,
    )
    return queueStart.folder === null
      ? QueueMessages.text("targetRisk", { action })
      : QueueMessages.text("folderRisk", { action, folder: queueStart.folder })
  }

  /** Launches what is planned; `start` (Start now) is how it leaves the queue. */
  const submit = async (how?: RunStart) => {
    if (planned.request === null) return
    setBusy(true)
    const exit = await start({
      payload: { request: planned.request, ...(how === undefined ? {} : { start: how }) },
    })
    if (Exit.isSuccess(exit)) {
      const run = exit.value.run
      // Asked to start now, something took its folder or target meanwhile: it waits its turn.
      if (how?._tag === "Now" && run.status === "queued") {
        toast({ tone: "warning", title: t("queue.notStartedNow") })
      }
      if (pick !== null && pick.value !== null) rememberWorkspace(pick.value)
      // A session I asked for: its page, once the run opened it; the run's otherwise. Asked to
      // stay, the dialog only closes: the caller shows the new session where it is.
      const opened = after !== "stay" && session ? await sessionOf(run.id) : null
      // A kind whose runs lead to a page of Daive: that page, once it has it.
      const page =
        after !== "stay" && opensPage(catalog, launchable.subject) ? await pageOf(run.id) : null
      setBusy(false)
      closeLaunch()
      const route = routeAfterLaunch(
        after,
        run.id,
        opened !== null && Exit.isSuccess(opened) ? opened.value : null,
        page !== null && Exit.isSuccess(page) ? page.value : null,
      )
      if (route !== null) navigate(route)
      return
    }
    setBusy(false)
    const refusal = refusalOf(exit)
    setRefused(refusal?.message ?? failureTextOf(exit) ?? CatalogWebMessages.text("refused"))
    const busy = refusal?.needs.find((need) => need._tag === "Busy")
    setRefusedRun(busy?._tag === "Busy" ? busy.run : null)
    if (refusal?.needs.some((need) => need._tag === "Changed" || need._tag === "TargetGone")) {
      // What the dialog showed is stale: read the targets and their fields again.
      setReads({})
      onRefresh()
    }
  }

  /** Start now: past the places, the pause and the order; past a folder or target once told. */
  const startNow = () => {
    const risk = riskOf()
    if (risk !== null) setAsking(risk)
    else void submit({ _tag: "Now", over: false })
  }

  // Mod+Enter launches from anywhere in the dialog; Mod+Alt+Enter starts it now (a session I open
  // starts at once: it launches).
  const submitRef = useRef(submit)
  submitRef.current = submit
  const startNowRef = useRef(startNow)
  startNowRef.current = startNow
  const ready = planned.request !== null && !busy
  useEffect(() => {
    if (!ready) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing) return
      event.preventDefault()
      if (event.altKey && !session) startNowRef.current()
      else void submitRef.current()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [ready, session])

  const kindLabel = show(kindLabelOf(catalog, launchable.subject))
  const description = show(launchable.description)
  const issues = definitionIssuesOf(planned.needs)
  const outsideInputs = outsideInputsOf(planned, launchable).map(show)
  const [firstTarget] = snapshots
  // A session opened on a workspace: its folder is said under the title, and "Workspace" has
  // nothing left to say. Kept while a name gives no place for a moment: the header does not jump.
  const knownFolder = useRef<string | null>(null)
  if (workspaceFolder !== undefined) knownFolder.current = workspaceFolder
  const presetFolder = session && pick === null && snapshots.length > 0 ? knownFolder.current : null
  const whereShown =
    presetFolder === null || pickWorkspace !== undefined || launchable.effects === "external"

  // The focus goes where I have something to do: the first input still missing, else "Launch"
  // (Enter launches what is ready), never the workspace picker unless it is all that is missing.
  const body = useRef<HTMLFormElement | null>(null)
  const primary = useRef<HTMLButtonElement & HTMLAnchorElement>(null)
  // Once the plan says what is missing or that it is ready: "Launch" is never focused while it is
  // disabled, or its reason would open in a tooltip that Escape closes instead of the dialog.
  const focused = useRef(false)
  const settled = readiness._tag === "Ready" || readiness._tag === "Missing"
  useEffect(() => {
    if (focused.current || !settled) return
    const frame = requestAnimationFrame(() => {
      focused.current = true
      const missing = body.current?.querySelector<HTMLElement>(
        ".field-missing input, .field-missing textarea",
      )
      const target = missing ?? (readiness._tag === "Ready" ? primary.current : null)
      // Never a jump of the body: a field low in it is brought just into view.
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: "nearest" })
    })
    return () => cancelAnimationFrame(frame)
  }, [settled, readiness._tag])

  const fieldIssues = Object.fromEntries(
    Object.entries(fieldIssuesOf(planned)).map(([name, issue]) => [
      name,
      <TextView key={name} text={issue} />,
    ]),
  )

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeLaunch()
      }}
      size="lg"
      // The form itself first, never a button with a tooltip (Escape would close the tooltip);
      // the effect above then moves the focus where there is something to do.
      initialFocus={body}
      tile={
        <SubjectTile
          subject={launchable.subject}
          label={kindLabel}
          title={description === "" ? undefined : description}
        />
      }
      title={title}
      description={
        snapshots.length === 0 || pick !== null ? (
          <span>{session ? t("sessionAnywhere") : t("launchedFromDaive")}</span>
        ) : (
          // What it runs on, once: "team/api!42 · Fix login redirect", or for a session on a
          // workspace "api · its folder". The tile says the kind.
          <span className="flex min-w-0 items-center gap-x-1.5">
            <span className="shrink-0 font-mono text-mono-sm text-primary">
              {f.list(snapshots.map((snapshot) => snapshot.label))}
            </span>
            {presetFolder !== null ? (
              <>
                <Dot />
                <MiddleTruncate
                  text={presetFolder}
                  className="min-w-0 font-mono text-mono-sm text-tertiary"
                />
              </>
            ) : firstTarget === undefined ||
              snapshots.length > 1 ||
              firstTarget.title === "" ||
              firstTarget.title === firstTarget.label ? null : (
              <>
                <Dot />
                <span className="min-w-0 truncate text-body text-primary">{firstTarget.title}</span>
              </>
            )}
          </span>
        )
      }
      footerStatus={<ReadinessLine readiness={readiness} start={queueStart} />}
      footer={
        <>
          <Button variant="secondary" onClick={closeLaunch}>
            {t("cancel")}
          </Button>
          <Button
            ref={primary}
            variant="primary"
            icon={Play}
            pending={busy}
            disabledReason={
              readiness._tag === "Ready" ? undefined : readiness._tag === "Missing" ? (
                t("missing", { items: readiness.items.map(show).join(" · ") })
              ) : (
                <TextView text={readiness.reason} />
              )
            }
            onClick={() => void submit()}
            shortcut="mod+enter"
            showShortcut
          >
            {busy ? t("launching") : session ? t("createSession") : t("launch")}
          </Button>
          {session ? null : (
            <Menu
              align="end"
              aria-label={t("launchOptions")}
              items={[
                {
                  key: "now",
                  label: t("queue.startNow"),
                  icon: Zap,
                  shortcut: "Mod+Alt+Enter",
                  onSelect: startNow,
                  ...(ready ? {} : { disabled: true }),
                },
              ]}
              trigger={
                <IconButton
                  icon={ChevronDown}
                  variant="primary"
                  label={t("launchOptions")}
                  disabled={!ready}
                />
              }
            />
          )}
          <StartAnywayDialog
            risk={asking}
            onOpenChange={(open) => {
              if (!open) setAsking(null)
            }}
            onConfirm={async () => {
              setAsking(null)
              await submit({ _tag: "Now", over: true })
              return null
            }}
          />
        </>
      }
    >
      <form
        ref={body}
        tabIndex={-1}
        className="flex flex-col gap-5 outline-hidden"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {/* "Where": a sentence and its folder; the picker only when needed. */}
        {whereShown ? (
          <section
            aria-label={session ? t("workspace") : t("where")}
            className="flex min-w-0 flex-col gap-1.5"
          >
            <span className="text-body font-medium text-primary">
              {session ? t("workspace") : t("where")}
            </span>
            {pick === null ? null : pick.workspaces.every((one) => !one.available) ? (
              <Banner tone="waiting" icon={TriangleAlert}>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {t("noWorkspace")}
                  <Button
                    size="sm"
                    variant="link"
                    icon={FolderPlus}
                    onClick={() => {
                      closeLaunch()
                      navigate("/workspaces?add=1")
                    }}
                  >
                    {t("addWorkspace")}
                  </Button>
                </span>
              </Banner>
            ) : (
              <Select<string>
                aria-label={t("workspace")}
                value={pick.value}
                placeholder={t("pickWorkspace")}
                onChange={pick.onChange}
                options={pick.workspaces
                  .filter((one) => one.available)
                  .map((one) => ({ value: one.id, label: one.name }))}
              />
            )}
            {pickWorkspace === undefined ? null : (
              <Select<string>
                aria-label={t("workspace")}
                value={choices.workspace}
                placeholder={t("need.workspace")}
                onChange={(workspace) => setChoices((now) => ({ ...now, workspace }))}
                options={workspaceOptions(pickWorkspace, context.workspaces).map((one) => ({
                  value: one.value,
                  label: one.label,
                  ...(one.linked ? { description: t("linked") } : {}),
                }))}
              />
            )}
            {where === null ? (
              pick === null && pickWorkspace === undefined ? (
                <span className="text-body text-tertiary">
                  {t(waitsForTarget ? "whereTarget" : "whereLater")}
                </span>
              ) : null
            ) : (
              <>
                {/* A session's preview says where it works: the folder alone, under the picker. */}
                {session && pick !== null ? null : (
                  <span className="text-body font-medium text-primary">
                    {where.workspace} · <TextView text={where.checkout} />
                  </span>
                )}
                <span className="group/path flex min-w-0 items-center gap-1">
                  <MiddleTruncate
                    text={where.path}
                    className="min-w-0 font-mono text-mono-sm text-tertiary"
                  />
                  <CopyButton
                    value={where.path}
                    className="opacity-0 transition-opacity group-hover/path:opacity-100 focus-within:opacity-100"
                  />
                </span>
              </>
            )}
            {launchable.effects === "external" ? <Note>{t("actsOutside")}</Note> : null}
          </section>
        ) : null}
        {fields.length === 0 ? null : (
          <SchemaFields
            fields={fields}
            values={values}
            issues={fieldIssues}
            onChange={(name, value) => {
              if (!isValue(value)) return
              setChoices((now) => ({ ...now, inputs: { ...now.inputs, [name]: value } }))
            }}
          />
        )}
        {session && policy !== null ? (
          <>
            {policy.disallowedTools === undefined && policy.daiveTools === undefined ? null : (
              <Note icon={ShieldMinus}>
                {[
                  ...(policy.disallowedTools === undefined
                    ? []
                    : [t("policy.denied", { tools: f.list(policy.disallowedTools) })]),
                  ...(policy.daiveTools === undefined
                    ? []
                    : [
                        policy.daiveTools.length === 0
                          ? t("policy.noDaiveTool")
                          : t("policy.daiveTools", { tools: f.list(policy.daiveTools) }),
                      ]),
                ].join(" ")}
              </Note>
            )}
            {policy.modes === undefined ||
            typeof values.mode !== "string" ||
            policy.modes.some((mode) => mode === values.mode) ? null : (
              <Banner tone="waiting" icon={TriangleAlert}>
                {t("policy.mode")}
              </Banner>
            )}
          </>
        ) : null}
        {planned.readsOutside ? (
          <Note icon={Quote}>
            <span data-testid="launch-reads-outside">
              {outsideInputs.length === 0
                ? t("readsOutside")
                : t("readsOutsideNote", { inputs: f.list(outsideInputs) })}
            </span>
          </Note>
        ) : null}
        {session ? null : <WhatRuns launchable={launchable} plan={planned} />}
        {issues.length === 0 ? null : (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-danger-line bg-danger-soft px-3 py-2.5 text-small text-danger"
          >
            <div className="flex items-start justify-between gap-3">
              <span className="font-medium">{t("issuesTitle")}</span>
              {launchable.editor === undefined ? null : (
                <a
                  href={hrefOf(launchable.editor)}
                  onClick={() => closeLaunch()}
                  className="shrink-0 font-medium underline underline-offset-2"
                >
                  {t("openInEditor")}
                </a>
              )}
            </div>
            <ul className="flex list-disc flex-col gap-1 pl-4">
              {issues.map((issue, index) => (
                <li key={index}>
                  <TextView text={issueText(issue)} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {sentences.length === 0 ? null : (
          <Banner tone="waiting" icon={TriangleAlert}>
            <ul className="flex flex-col gap-1">
              {sentences.map((need, index) => (
                <li key={index}>
                  <TextView text={need} />
                </li>
              ))}
            </ul>
          </Banner>
        )}
        {refused === null ? null : (
          <Banner tone="danger" icon={CircleAlert}>
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <TextView text={refused} />
              {refusedRun === null ? null : (
                <a
                  href={hrefOf(`/runs/${refusedRun}`)}
                  onClick={() => closeLaunch()}
                  className="font-medium text-link underline-offset-2 hover:underline"
                >
                  {t("seeRun")}
                </a>
              )}
            </span>
          </Banner>
        )}
      </form>
    </Dialog>
  )
}

/** The dialog while something it needs is not there: loading, a target gone, an action gone. */
const LaunchState = ({ children }: { readonly children: ReactNode }) => {
  const t = useT(CatalogWebMessages)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeLaunch()
      }}
      title={t("launchTitle")}
      footer={
        <Button variant="ghost" onClick={closeLaunch}>
          {t("cancel")}
        </Button>
      }
    >
      {children}
    </Dialog>
  )
}

const LaunchDialog = ({ input }: { readonly input: LaunchInput }) => {
  const t = useT(CatalogWebMessages)
  const catalog = useMenuContext()
  const [subject, setSubject] = useState<Subject | null>(input.subject ?? null)
  const [choices, setChoices] = useState<Choices>(() => choicesOf(input.prefill))
  const [picked, setPicked] = useState<string | null>(null)
  const early = catalog === null || subject === null ? null : launchableIn(catalog.catalog, subject)
  // Opened on no target, an action that launches from a workspace takes the one I pick here.
  const picking = input.targets.length === 0 && early !== null && picksWorkspace(early)
  const workspace = picking
    ? (picked ?? firstWorkspaceOf(catalog?.context.workspaces ?? [], lastWorkspace()))
    : null
  const targets = useMemo<ReadonlyArray<TargetRef>>(
    () => (workspace === null ? input.targets : [{ kind: WORKSPACE_KIND, id: workspace }]),
    [workspace, input.targets],
  )
  const read = useTargets(targets)
  const refresh = useAtomRefresh(targetsAtom(refsKey(targets)))
  // While another workspace is read, the dialog keeps showing the last one rather than a skeleton.
  const last = useRef<AsyncResult.AsyncResult<ReadonlyArray<TargetLookup>, unknown> | null>(null)
  if (AsyncResult.isSuccess(read)) last.current = read
  const lookups =
    picking && AsyncResult.isInitial(read) && last.current !== null ? last.current : read

  if (catalog === null) {
    return (
      <LaunchState>
        <SkeletonText lines={4} />
      </LaunchState>
    )
  }
  const launchable = subject === null ? null : launchableIn(catalog.catalog, subject)
  if (subject !== null && launchable === null) {
    return (
      <LaunchState>
        <EmptyState
          icon={CircleAlert}
          size="section"
          title={t("subjectGone")}
          description={t("subjectGoneHint")}
        />
      </LaunchState>
    )
  }
  if (targets.length > 0 && AsyncResult.isInitial(lookups)) {
    return (
      <LaunchState>
        <SkeletonText lines={4} />
      </LaunchState>
    )
  }
  // A batch: each target launched on its own, those that cannot be read said in their line.
  if (input.batch === true && targets.length > 1 && AsyncResult.isSuccess(lookups)) {
    const found = snapshotsOf(lookups.value.filter((one) => one._tag === "Found")) ?? []
    if (launchable === null) {
      return (
        <LaunchState>
          <div className="flex flex-col gap-3">
            <p className="text-small text-secondary">{t("pickAction")}</p>
            <SubjectPicker
              snapshots={found.slice(0, 1)}
              context={catalog.context}
              onPick={setSubject}
            />
          </div>
        </LaunchState>
      )
    }
    return (
      <LaunchTargets
        launchable={launchable}
        lookups={lookups.value}
        catalog={catalog.catalog}
        context={catalog.context}
        choices={choices}
        setChoices={setChoices}
      />
    )
  }
  const snapshots =
    targets.length === 0 ? [] : AsyncResult.isSuccess(lookups) ? snapshotsOf(lookups.value) : null
  if (snapshots === null) {
    const gone = AsyncResult.isSuccess(lookups)
      ? lookups.value.find((one) => one._tag === "Gone")
      : undefined
    return (
      <LaunchState>
        <EmptyState
          icon={CircleAlert}
          size="section"
          title={t("targetGone")}
          description={gone?._tag === "Gone" ? <TextView text={gone.reason} /> : undefined}
          primary={
            <Button variant="secondary" onClick={refresh}>
              {t("retry")}
            </Button>
          }
        />
      </LaunchState>
    )
  }
  if (launchable === null) {
    return (
      <LaunchState>
        <div className="flex flex-col gap-3">
          <p className="text-small text-secondary">{t("pickAction")}</p>
          <SubjectPicker snapshots={snapshots} context={catalog.context} onPick={setSubject} />
        </div>
      </LaunchState>
    )
  }
  return (
    <LaunchForm
      launchable={launchable}
      snapshots={snapshots}
      catalog={catalog.catalog}
      context={catalog.context}
      choices={choices}
      setChoices={setChoices}
      pick={
        picking
          ? { value: workspace, workspaces: catalog.context.workspaces, onChange: setPicked }
          : null
      }
      onRefresh={refresh}
      after={input.after}
    />
  )
}

/**
 * The one launch dialog of the app, opened by `Host.launch`: the action and its targets read
 * again, what it needs asked, what will run shown, and `Launch` once nothing is missing. It
 * launches nothing by itself. A refusal says why in the dialog; a stale plan reads everything
 * again. Mounted once by the shell.
 */
export const LaunchHost = () => {
  const input = useLaunchInput()
  const path = usePath()
  const [openedAt, setOpenedAt] = useState(path)
  // The dialog belongs to the page it was opened from: leaving the page closes it.
  useEffect(() => {
    if (input === null) setOpenedAt(path)
    else if (path !== openedAt) closeLaunch()
  }, [input, path, openedAt])
  if (input === null) return null
  const key = `${refsKey(input.targets)}|${input.subject === undefined ? "" : subjectKey(input.subject)}|${input.batch === true ? "batch" : ""}`
  return <LaunchDialog key={key} input={input} />
}
