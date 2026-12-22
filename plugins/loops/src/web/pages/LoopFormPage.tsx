import {
  type CatalogSnapshot,
  issueText,
  type LaunchPlan,
  LaunchRefused,
  NO_CHOICES,
  pageField,
  plan as planLaunch,
  type TargetSnapshot,
  type Workspace,
  type WorkspaceHint,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Dialog,
  ErrorState,
  Field,
  type FormSectionStatus,
  Input,
  Page,
  PageHeader,
  PageNotFound,
  PreviewCard,
  SkeletonText,
  Step,
  Steps,
  useWizard,
  Wizard,
} from "@daive/sdk/ui"
import {
  catalogAtom,
  causeTextOf,
  hrefOf,
  loadableOf,
  navigate,
  type PageProps,
  runAtom,
  useHost,
  usePageContext,
  useQuery,
  useShortcut,
  WorkspacesField,
  workspacesAtom,
} from "@daive/sdk/web"
import { useAtom, useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  FileQuestion,
  FolderGit2,
  Gauge,
  History,
  ListChecks,
  Repeat,
  RotateCcw,
  Target,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { LoopsMessages } from "../../messages.ts"
import { LABEL_AT_MOST, UNNAMED } from "../../shared/document.ts"
import { LOOP_LIMITS } from "../../shared/limits.ts"
import type { LoopEntry } from "../../shared/rpcs.ts"
import { parseUntil } from "../../shared/until.ts"
import { DeleteLoopDialog } from "../components/KeptLoopRow.tsx"
import {
  BoundFields,
  CheckFields,
  type FieldsProps,
  GoalFields,
  WhereFields,
} from "../components/LoopFields.tsx"
import { StartBar } from "../components/StartBar.tsx"
import {
  launchAtom,
  loopRunsAtom,
  loopsAtom,
  PLUGIN_ID,
  saveLoopAtom,
  typedAtom,
  typeInAtom,
  workspaceTargetAtom,
} from "../data/atoms.ts"
import {
  documentOf,
  EMPTY_FORM,
  type FormField,
  type FormIssue,
  formIssues,
  formOfDocument,
  formOfInputs,
  type LoopForm,
  launchInputsOf,
  sameLoop,
  startIn,
  suggestedLabel,
} from "../model/form.ts"
import { usualWorkspace } from "../model/list.ts"
import { valueText } from "../model/pulse.ts"
import { listRoute, loopRoute } from "../routes.ts"

/** In this order: the check is tried in the folder chosen before it. */
const SECTIONS = ["goal", "where", "check", "bounds"] as const
type Section = (typeof SECTIONS)[number]

/** One section a step, then what the loop will do. */
const STEP_IDS = [...SECTIONS, "review"] as const

const ICONS = { goal: Target, check: ListChecks, where: FolderGit2, bounds: Gauge } as const

const FIELDS: Readonly<Record<Section, ReadonlyArray<FormField>>> = {
  goal: ["label", "goal"],
  check: ["check", "until"],
  where: ["workspace"],
  bounds: ["rounds", "hours", "dollars", "every"],
}

/** What `typedAtom` keeps the form of the loop `name` under. */
const keptKey = (name: string) => `l/${name}`

const anchorOf = (section: Section) => `loop-${section}`

/** The step of the form a field is in. */
const stepOf = (field: FormField): Section =>
  SECTIONS.find((section) => FIELDS[section].includes(field)) ?? "goal"

const useBreadcrumb = () => {
  const t = useT(LoopsMessages)
  return [{ label: t("page.title"), href: hrefOf(listRoute()) }]
}

/** What the loop will do, step by step, as the form stands. */
const Glance = ({ form }: { readonly form: LoopForm }) => {
  const t = useT(LoopsMessages)
  const until = form.done === "number" ? parseUntil(form.until) : null
  const { rounds, hours, dollars } = documentOf(form)
  const watch = form.done === "watch"
  const steps = watch
    ? [
        { title: t("glance.look"), says: t("glance.watchRound") },
        { title: t("glance.ends"), says: t("glance.done.watch") },
      ]
    : [
        { title: t("glance.measure"), says: t("glance.zero") },
        { title: t("glance.rounds"), says: t("glance.round") },
        {
          title: t("glance.stuck"),
          says: t("glance.stalled", {
            tack: LOOP_LIMITS.newTackAfter,
            ask: LOOP_LIMITS.askAfter,
          }),
        },
        {
          title: t("glance.ends"),
          says:
            form.done === "pass"
              ? t("glance.done.pass")
              : until === null
                ? t("glance.done.goal")
                : t("glance.done.number", { goal: valueText(until, until.goal) }),
        },
      ]
  return (
    <PreviewCard title={t("glance.title")} icon={Repeat}>
      <Steps>
        {steps.map((step, index) => (
          <Step key={step.title} number={index + 1} title={step.title}>
            {step.says}
          </Step>
        ))}
      </Steps>
      <p className="mt-4 text-small text-secondary tabular-nums">
        {t("kept.bounds", { rounds, hours, dollars })}
      </p>
    </PreviewCard>
  )
}

/** Asks the name a loop is kept under, then keeps it. */
const KeepDialog = ({
  open,
  onOpenChange,
  suggested,
  onKeep,
}: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly suggested: string
  /** `null` once it is kept, else why not. */
  readonly onKeep: (label: string, workspaces: ReadonlyArray<WorkspaceHint>) => Promise<ReactNode>
}) => {
  const t = useT(LoopsMessages)
  const [typed, setTyped] = useState<string | null>(null)
  const [workspaces, setWorkspaces] = useState<ReadonlyArray<WorkspaceHint>>([])
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  const label = typed ?? suggested
  const keep = async () => {
    if (pending || label.trim() === "") return
    setPending(true)
    setFailure(await onKeep(label, workspaces))
    setPending(false)
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={t("keep.title")}
      description={t("keep.body")}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("keep.cancel")}
          </Button>
          <Button
            variant="primary"
            pending={pending}
            disabled={label.trim() === ""}
            onClick={() => void keep()}
          >
            {t("bar.save")}
          </Button>
        </>
      }
    >
      <Field label={t("keep.name")} error={failure}>
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            maxLength={LABEL_AT_MOST}
            placeholder={t("keep.placeholder")}
            value={label}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void keep()
            }}
          />
        )}
      </Field>
      <WorkspacesField value={workspaces} onChange={setWorkspaces} />
    </Dialog>
  )
}

/** The launch the form would make, computed as the launch box does; `null` before the catalog is read. */
const usePlans = (
  form: LoopForm,
  /** The name of the loop I keep, when the form says what its file says: launched as itself. */
  asKept: string | null,
  catalog: CatalogSnapshot,
  workspaces: ReadonlyArray<Workspace>,
): { readonly typed: LaunchPlan | null; readonly launched: LaunchPlan | null } => {
  const read = useAtomValue(workspaceTargetAtom(form.workspace ?? ""))
  return useMemo(() => {
    const targets: ReadonlyArray<TargetSnapshot> = AsyncResult.isSuccess(read)
      ? read.value.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : []))
      : []
    const planOf = (name: string, inputs: typeof NO_CHOICES.inputs): LaunchPlan | null => {
      const launchable = catalog.launchables.find(
        ({ subject }) => subject.kind === "loop" && subject.name === name,
      )
      return launchable === undefined
        ? null
        : planLaunch({
            launchable,
            targets,
            kinds: catalog.targetKinds,
            workspaces,
            reads: {},
            choices: { ...NO_CHOICES, inputs },
          })
    }
    const typed = planOf(UNNAMED, launchInputsOf(form))
    return { typed, launched: (asKept === null ? null : planOf(asKept, {})) ?? typed }
  }, [read, form, asKept, catalog, workspaces])
}

const LoopEditor = ({
  formKey,
  initial,
  entry,
  catalog,
  workspaces,
  note,
}: {
  /** What I typed is kept under it. */
  readonly formKey: string
  readonly initial: LoopForm
  /** The loop I keep, `null` for a new one. */
  readonly entry: LoopEntry | null
  readonly catalog: CatalogSnapshot
  readonly workspaces: ReadonlyArray<Workspace>
  readonly note?: string
}) => {
  const t = useT(LoopsMessages)
  const host = useHost()
  const [typed, setTyped] = useAtom(typedAtom(formKey))
  const base = entry?.digest ?? null
  const dirty = typed !== null && !sameLoop(typed.form, initial)
  // Nothing changed but the folder: the form follows the file.
  const form: LoopForm =
    typed === null ? initial : dirty ? typed.form : { ...initial, workspace: typed.form.workspace }
  const stale = dirty && typed.base !== base
  const [tried, setTried] = useState<"start" | "keep" | null>(null)
  const [failure, setFailure] = useState<ReactNode>(null)
  const [pending, setPending] = useState<"start" | "save" | null>(null)
  const [keeping, setKeeping] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // What I type is not kept through a reload, so neither is the step.
  const wizard = useWizard(STEP_IDS, null)
  /** Shows the step of a field, and puts the focus in it. */
  const reveal = (field: FormField) => wizard.reveal(stepOf(field), `[data-field="${field}"]`)
  const launch = useAtomSet(launchAtom, { mode: "promiseExit" })
  const save = useAtomSet(saveLoopAtom, { mode: "promiseExit" })
  const typeIn = useAtomSet(typeInAtom)
  const readAgain = useAtomRefresh(workspaceTargetAtom(form.workspace ?? ""))
  const kept = entry !== null
  const plans = usePlans(form, kept && !dirty ? entry.name : null, catalog, workspaces)

  const change = (next: (now: LoopForm) => LoopForm) => {
    setFailure(null)
    setTyped((now) => ({
      form: next(now === null ? initial : dirty ? now.form : form),
      base: dirty && now !== null ? now.base : base,
    }))
  }

  const toStart = formIssues(form, { start: true, keep: kept })
  // Changed and not saved, only a save is offered: what the start alone needs is not said yet.
  const toFill = kept && dirty ? formIssues(form, { start: false, keep: true }) : toStart
  // What is missing is said once I tried; what is written wrong, at once.
  const shown = toStart.filter(
    (issue) =>
      !issue.missing ||
      (tried === "start" ? true : tried === "keep" && issue.field !== "workspace"),
  )

  const start = async () => {
    if (pending !== null || (kept && dirty)) return
    const [first] = toStart
    if (first !== undefined) {
      setTried("start")
      reveal(first.field)
      return
    }
    const request = plans.launched?.request ?? null
    if (request === null) {
      // What only the launch box can settle (a branch it cannot use, a problem of the catalog).
      host.launch({
        targets: [],
        subject: { kind: "loop", name: UNNAMED },
        prefill: { inputs: launchInputsOf(form), workspace: form.workspace },
      })
      return
    }
    setPending("start")
    setFailure(null)
    const exit = await launch({ payload: { request } })
    setPending(null)
    if (Exit.isSuccess(exit)) {
      setTyped(null)
      navigate(`/runs/${exit.value.run.id}`)
      return
    }
    // What the plan was made from moved: read it again, so that the next press starts from it.
    readAgain()
    const error = Option.getOrUndefined(Cause.findErrorOption(exit.cause))
    setFailure(
      <TextView text={error instanceof LaunchRefused ? error.message : causeTextOf(exit.cause)} />,
    )
  }

  /** Writes the loop under `label`: `null` once done, else why not. */
  const write = async (label: string, only: ReadonlyArray<WorkspaceHint>): Promise<ReactNode> => {
    const document = documentOf({ ...form, label, workspaces: only })
    const exit = await save({
      payload: { name: entry?.name ?? null, document, base: typed?.base ?? base },
    })
    if (Exit.isFailure(exit)) return <TextView text={causeTextOf(exit.cause)} />
    setTried(null)
    const saved = { form: formOfDocument(document, form.workspace), base }
    if (entry === null) {
      // Where I was going to start it is not in the file: the loop's own page takes it over.
      setTyped(null)
      typeIn({ key: keptKey(exit.value.name), typed: { ...saved, base: exit.value.digest } })
      navigate(loopRoute(exit.value.name), { replace: true })
    } else setTyped(saved)
    host.toast({
      tone: "success",
      title: LoopsMessages.text("bar.saved", { name: document.label }),
    })
    return null
  }
  const saveIt = async () => {
    if (pending !== null || (kept && !dirty)) return
    const [first] = formIssues(form, { start: false, keep: kept })
    if (first !== undefined) {
      setTried("keep")
      reveal(first.field)
      return
    }
    if (!kept) {
      setKeeping(true)
      return
    }
    setPending("save")
    setFailure(await write(form.label, form.workspaces))
    setPending(null)
  }

  // What I typed lives in this page's memory: closing or reloading the tab would lose it.
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  const acts = useRef({ start, saveIt })
  acts.current = { start, saveIt }
  useShortcut(
    {
      id: `${PLUGIN_ID}.start`,
      keys: ["mod+enter"],
      scope: "editor",
      group: LoopsMessages.text("shortcut.group"),
      label: LoopsMessages.text("bar.start"),
      run: () => void acts.current.start(),
    },
    [],
  )
  useShortcut(
    {
      id: `${PLUGIN_ID}.save`,
      keys: ["mod+s"],
      scope: "editor",
      group: LoopsMessages.text("shortcut.group"),
      label: LoopsMessages.text("bar.save"),
      run: () => void acts.current.saveIt(),
    },
    [],
  )
  usePageContext({
    owner: PLUGIN_ID,
    kind: "form",
    fields: {
      loop: pageField.technical(entry?.name ?? UNNAMED),
      done: pageField.technical(form.done),
      toFill: pageField.technical(toStart.map((issue) => issue.field)),
    },
  })

  const statusOf = (section: Section): FormSectionStatus => {
    const inside = (issues: ReadonlyArray<FormIssue>) =>
      issues.filter((issue) => FIELDS[section].includes(issue.field)).length
    const issues = inside(shown)
    return issues > 0 ? { issues } : inside(toStart) > 0 ? "pending" : "done"
  }
  const props: FieldsProps = { form, change, issues: shown }
  const title = kept ? form.label || entry.name : t("form.newTitle")
  const bodies: Readonly<Record<Section, ReactNode>> = {
    goal: <GoalFields {...props} named={kept} />,
    check: <CheckFields {...props} plan={plans.typed} />,
    where: <WhereFields {...props} workspaces={workspaces} named={kept} />,
    bounds: <BoundFields {...props} />,
  }
  const { rounds, hours, dollars } = documentOf(form)
  const listed = (...parts: ReadonlyArray<string | undefined>) =>
    parts.filter((part) => part !== undefined && part.trim() !== "").join(" · ")
  const summaries: Readonly<Record<Section, string>> = {
    goal: listed(kept ? form.label : undefined, form.goal),
    where: listed(
      workspaces.find((one) => one.id === form.workspace)?.name,
      form.isolated ? t("field.isolated") : undefined,
    ),
    check:
      form.done === "watch"
        ? t("row.watch")
        : listed(form.check, form.done === "number" ? form.until : undefined),
    bounds: t("kept.bounds", { rounds, hours, dollars }),
  }
  const steps = STEP_IDS.map((step) => ({
    id: step,
    title: t(`section.${step}`),
    description: t(`section.${step}.help`),
    ...(step === "review"
      ? {}
      : {
          summary: summaries[step],
          sections: [
            {
              id: anchorOf(step),
              icon: ICONS[step],
              title: t(`section.${step}`),
              description: t(`section.${step}.help`),
              status: statusOf(step),
              children: bodies[step],
            },
          ],
        }),
  }))
  return (
    <Page
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          size="detail"
          sticky={false}
          breadcrumb={useBreadcrumb()}
          description={
            kept ? (
              <span title={entry.file}>
                {t("form.keptIn")}{" "}
                <span className="font-mono text-mono-sm">{`loops/${entry.name}.json`}</span>
              </span>
            ) : (
              (note ?? t("form.newDescription"))
            )
          }
          actions={
            kept ? (
              <Button variant="danger" size="sm" icon={Trash2} onClick={() => setDeleting(true)}>
                {t("kept.delete")}
              </Button>
            ) : undefined
          }
        />
      }
    >
      {/* A form, so that the keys of the try (Alt+T) act from anywhere in it while Check shows. */}
      <form className="flex flex-col gap-4" onSubmit={(event) => event.preventDefault()}>
        {stale ? (
          <Banner
            tone="waiting"
            icon={History}
            actions={
              <>
                <Button size="sm" icon={RotateCcw} onClick={() => setTyped(null)}>
                  {t("form.reload")}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setTyped({ form, base })}>
                  {t("form.keepMine")}
                </Button>
              </>
            }
          >
            {t("form.stale")}
          </Banner>
        ) : null}
        <Wizard
          {...wizard}
          steps={steps}
          intent={kept ? "edit" : "create"}
          aside={<Glance form={form} />}
          footer={({ previous, next, acts }) => (
            <StartBar
              kept={kept}
              dirty={dirty}
              missing={toFill.length}
              failure={failure}
              pending={pending}
              onShowMissing={() => {
                setTried(kept && dirty ? "keep" : "start")
                const [first] = toFill
                if (first !== undefined) reveal(first.field)
              }}
              onDiscard={() => {
                setTyped(null)
                setTried(null)
                setFailure(null)
              }}
              onSave={() => void saveIt()}
              onStart={() => void start()}
              previous={previous}
              next={next}
              acts={acts}
            />
          )}
        />
      </form>
      {keeping ? (
        <KeepDialog
          open
          onOpenChange={setKeeping}
          suggested={suggestedLabel(form.goal)}
          onKeep={write}
        />
      ) : null}
      {kept ? (
        <DeleteLoopDialog
          entry={entry}
          open={deleting}
          onOpenChange={setDeleting}
          onDone={() => navigate(listRoute(), { replace: true })}
        />
      ) : null}
    </Page>
  )
}

const Loading = () => {
  const t = useT(LoopsMessages)
  return (
    <Page
      header={
        <PageHeader title={t("form.loading")} documentTitle={t("form.loading")} size="detail" />
      }
    >
      <div role="status" aria-label={t("form.loading")}>
        <SkeletonText lines={6} />
      </div>
    </Page>
  )
}

const Unread = ({ why }: { readonly why: ReactNode }) => {
  const t = useT(LoopsMessages)
  return (
    <Page
      header={
        <PageHeader
          title={t("form.loading")}
          documentTitle={t("form.loading")}
          size="detail"
          breadcrumb={useBreadcrumb()}
        />
      }
    >
      <ErrorState title={t("page.error")} message={why} />
    </Page>
  )
}

/** What a form needs before it shows: what can be launched, where, and where I launched last. */
const useSurroundings = () => {
  const catalog = loadableOf(useAtomValue(catalogAtom))
  const workspaces = loadableOf(useAtomValue(workspacesAtom))
  const runs = useAtomValue(loopRunsAtom)
  if (catalog._tag === "Ready" && workspaces._tag === "Ready" && !AsyncResult.isInitial(runs)) {
    return {
      _tag: "Ready",
      catalog: catalog.value,
      workspaces: workspaces.value,
      usual: usualWorkspace(
        workspaces.value.map((one) => one.id),
        AsyncResult.isSuccess(runs) ? runs.value : [],
      ),
    } as const
  }
  const failed =
    catalog._tag === "Failed" ? catalog : workspaces._tag === "Failed" ? workspaces : null
  return failed === null
    ? ({ _tag: "Loading" } as const)
    : ({ _tag: "Failed", why: failed.error } as const)
}

/** A new loop filled in from the run `run`: its values, its folder. */
const FromRun = ({ run }: { readonly run: string }) => {
  const t = useT(LoopsMessages)
  const around = useSurroundings()
  const read = loadableOf(useAtomValue(runAtom(run)))
  if (around._tag === "Failed") return <Unread why={around.why} />
  if (read._tag === "Failed") return <Unread why={read.error} />
  if (around._tag === "Loading" || read._tag === "Loading") return <Loading />
  const { workspace } = read.value.placement
  const there = around.workspaces.some((one) => one.id === workspace)
  return (
    <LoopEditor
      formKey={`new/${run}`}
      initial={formOfInputs(read.value.inputs, there ? workspace : around.usual)}
      entry={null}
      catalog={around.catalog}
      workspaces={around.workspaces}
      note={t("form.fromRun")}
    />
  )
}

const Blank = () => {
  const around = useSurroundings()
  if (around._tag === "Failed") return <Unread why={around.why} />
  if (around._tag === "Loading") return <Loading />
  return (
    <LoopEditor
      formKey="new"
      initial={{ ...EMPTY_FORM, workspace: around.usual }}
      entry={null}
      catalog={around.catalog}
      workspaces={around.workspaces}
    />
  )
}

/** `/p/loops/new`: a loop to start, or to keep; `?run=` fills it in from one of my runs. */
export const NewLoopPage = () => {
  const run = useQuery().get("run")
  return run === null ? <Blank /> : <FromRun key={run} run={run} />
}

/** A file of the loops' folder that does not read: why, and where it is. */
const BrokenFile = ({ entry }: { readonly entry: LoopEntry }) => {
  const t = useT(LoopsMessages)
  return (
    <Page
      header={
        <PageHeader
          title={entry.name}
          documentTitle={entry.name}
          size="detail"
          breadcrumb={useBreadcrumb()}
        />
      }
    >
      <Banner tone="danger" icon={TriangleAlert}>
        <span className="flex flex-col gap-1">
          <span className="font-medium">{t("form.unreadable")}</span>
          {entry.issues.map((issue, index) => (
            <span key={index} className="break-words">
              <TextView text={issueText(issue)} />
            </span>
          ))}
          <span>{t("form.unreadableHelp")}</span>
          <code
            className="font-mono text-mono-sm"
            title={entry.file}
          >{`loops/${entry.name}.json`}</code>
        </span>
      </Banner>
    </Page>
  )
}

/** `/p/loops/l/:name`: a loop I keep, to change or to start. */
export const KeptLoopPage = ({ params }: PageProps) => {
  const t = useT(LoopsMessages)
  const name = params.name ?? ""
  const around = useSurroundings()
  const loops = loadableOf(useAtomValue(loopsAtom))
  const breadcrumb = useBreadcrumb()
  if (loops._tag === "Failed") return <Unread why={loops.error} />
  if (around._tag === "Failed") return <Unread why={around.why} />
  if (loops._tag === "Loading" || around._tag === "Loading") return <Loading />
  const entry = loops.value.find((one) => one.name === name)
  if (entry === undefined) {
    return (
      <PageNotFound
        title={t("form.notFound")}
        description={t("form.notFoundHelp")}
        icon={FileQuestion}
        breadcrumb={breadcrumb}
        back={{ label: t("form.back"), href: hrefOf(listRoute()) }}
      />
    )
  }
  if (entry.document === null) return <BrokenFile entry={entry} />
  return (
    <LoopEditor
      key={name}
      formKey={keptKey(name)}
      initial={formOfDocument(
        entry.document,
        startIn(around.usual, entry.document, around.workspaces),
      )}
      entry={entry}
      catalog={around.catalog}
      workspaces={around.workspaces}
    />
  )
}
