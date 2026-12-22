import {
  isEnded,
  type Launchable,
  launchableIn,
  newDraftId,
  type Run,
  subjectKey,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Dialog,
  List,
  type LucideIcon,
  SearchField,
  SkeletonRow,
  Tooltip,
} from "@daive/sdk/ui"
import {
  catalogAtom,
  causeTextOf,
  navigate,
  routeOf,
  runAtom,
  usePath,
  useShortcut,
  useSubjectLook,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { Plus } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { historyOf } from "../../shared/estimate.ts"
import { benchAtom, openBenchAtom, thenRunsAtom, writeBenchAtom } from "../data/atoms.ts"
import { type Fit, fitsAfter, followersOf, type Gave } from "../model/fit.ts"
import {
  gaveOf,
  sourceOf,
  type ThenChoice,
  type ThenKind,
  type ThenSource,
  withThen,
} from "../model/then.ts"
import { benchRoute } from "../routes.ts"
import { CARD_LOOKS } from "./looks.ts"

const noRun: Atom.Atom<AsyncResult.AsyncResult<Run, unknown>> = Atom.make(
  AsyncResult.initial<Run, unknown>(),
)

/** A line of the dialog: a next action, or a kind of step under « Or ». */
type Line =
  | { readonly _tag: "Fit"; readonly key: string; readonly group: string; readonly fit: Fit }
  | {
      readonly _tag: "Kind"
      readonly key: string
      readonly group: string
      readonly kind: ThenKind
      readonly each?: string | undefined
    }

const OR_KINDS: ReadonlyArray<ThenKind> = ["ask", "if", "each", "repeat", "wait"]

/** An output's name as a word: `review_notes` is `review notes`. */
const wordOf = (name: string): string => name.replace(/_/g, " ")

/** Every action with no issue, nothing filled: what I pick from when nothing takes what it gave. */
const anyOf = (launchables: ReadonlyArray<Launchable>): ReadonlyArray<Fit> =>
  launchables
    .filter((one) => one.issues.length === 0)
    .map((launchable) => ({
      launchable,
      action: subjectKey(launchable.subject),
      inputs: [],
      taken: 0,
      missing: [],
      ready: false,
      onTarget: false,
      after: 0,
    }))

/**
 * Adds what I chose at the end of the bench `id` once it is read, then opens it. Nothing is
 * launched: the finished run is adopted by the bench.
 */
const Adding = ({
  id,
  choice,
  source,
  onFailed,
}: {
  readonly id: string
  readonly choice: ThenChoice
  readonly source: ThenSource
  readonly onFailed: () => void
}) => {
  const t = useT(WorkflowsMessages)
  const state = useAtomValue(benchAtom(id))
  const write = useAtomSet(writeBenchAtom, { mode: "promiseExit" })
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    if (AsyncResult.isFailure(state)) {
      done.current = true
      onFailed()
      return
    }
    if (!AsyncResult.isSuccess(state)) return
    const bench = state.value
    if (bench._tag !== "Bench" || bench.entry.document === null) {
      done.current = true
      onFailed()
      return
    }
    done.current = true
    const document = withThen(bench.entry.document, bench.trace, source, choice)
    void write({ payload: { id, document, base: bench.entry.digest } }).then((exit) => {
      if (Exit.isFailure(exit)) onFailed()
      else navigate(benchRoute(id))
    })
  }, [state, id, choice, source, write, onFailed])
  return (
    <p className="text-small text-secondary" aria-live="polite">
      {t("then.adding")}
    </p>
  )
}

/** What `run` gave, as the dialog's first line says it: `gave 4 findings, report`. */
const useGaveText = (gave: ReadonlyArray<Gave>): string => {
  const t = useT(WorkflowsMessages)
  if (gave.length === 0) return t("then.gaveNothing")
  const what = gave
    .map((one) =>
      one.count === undefined
        ? wordOf(one.name)
        : t("then.count", { count: one.count, name: wordOf(one.name) }),
    )
    .join(", ")
  return t("then.gave", { what })
}

/** One action's line: its name, what fills it, what I still give, whether it asks, its `≈`. */
const FitLine = ({
  fit,
  gave,
  estimate,
}: {
  readonly fit: Fit
  readonly gave: ReadonlyArray<Gave>
  readonly estimate: number | null
}) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const Icon = useSubjectLook()(fit.launchable.subject).icon
  const counted = (name: string) => {
    const one = gave.find((output) => output.name === name)
    return one?.count === undefined
      ? wordOf(name)
      : t("then.count", { count: one.count, name: wordOf(name) })
  }
  const parts = [
    ...fit.inputs.flatMap((input) =>
      input.taken === null
        ? []
        : [t("then.takes", { input: input.input, output: counted(input.taken) })],
    ),
    ...fit.missing.map((name) => t("then.youGive", { name })),
    ...(fit.launchable.effects === "external" ? [t("then.asksFirst")] : []),
  ]
  return (
    <span className="flex w-full min-w-0 items-center gap-3">
      <Icon aria-hidden className="size-4 shrink-0 text-secondary" />
      <span className="truncate font-medium text-primary">{text(fit.launchable.label)}</span>
      <span className="min-w-0 flex-1 truncate text-small text-secondary">{parts.join(" · ")}</span>
      {estimate === null ? null : (
        <span className="shrink-0 text-small text-secondary tabular-nums">
          {t("then.estimate", { amount: estimate })}
        </span>
      )}
    </span>
  )
}

/** A kind of step under « Or ». */
const KindLine = ({
  kind,
  each,
}: {
  readonly kind: ThenKind
  readonly each?: string | undefined
}) => {
  const t = useT(WorkflowsMessages)
  const Icon: LucideIcon = CARD_LOOKS[kind].icon
  return (
    <span className="flex items-center gap-3">
      <Icon aria-hidden className="size-4 shrink-0 text-secondary" />
      <span className="font-medium text-primary">
        {each === undefined ? t(`step.${kind}`) : t("step.forEachOf", { name: wordOf(each) })}
      </span>
    </span>
  )
}

/**
 * « Then, with what it gave » (screen 1): what may come after the finished run `run`, the actions
 * that take what it gave first, filled. Choosing opens the bench on the run, adopted (nothing runs
 * again), with the choice added at the end; a run of a workflow, or a step of one, opens that
 * workflow.
 */
export const ThenDialog = ({
  run,
  open,
  onOpenChange,
}: {
  readonly run: Run
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const catalog = useAtomValue(catalogAtom)
  const runs = useAtomValue(thenRunsAtom)
  const refreshCatalog = useAtomRefresh(catalogAtom)
  const refreshRuns = useAtomRefresh(thenRunsAtom)
  const parentResult = useAtomValue(run.parent === null ? noRun : runAtom(run.parent))
  const openBench = useAtomSet(openBenchAtom, { mode: "promiseExit" })
  const [query, setQuery] = useState("")
  const [adding, setAdding] = useState<{
    readonly id: string
    readonly choice: ThenChoice
  } | null>(null)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  // A step of a workflow's run that ended: `Then` opens that workflow and adds at its end.
  const parent =
    AsyncResult.isSuccess(parentResult) &&
    parentResult.value.subject.kind === "workflow" &&
    isEnded(parentResult.value.status)
      ? parentResult.value
      : null
  const source = useMemo(() => sourceOf(run, parent), [run, parent])
  const parentLoading = run.parent !== null && AsyncResult.isInitial(parentResult)

  const ready = AsyncResult.isSuccess(catalog) && AsyncResult.isSuccess(runs) && !parentLoading
  const failed = AsyncResult.isFailure(catalog) || AsyncResult.isFailure(runs)

  const computed = useMemo(() => {
    if (!AsyncResult.isSuccess(catalog) || !AsyncResult.isSuccess(runs)) return null
    const specs = run.declared ?? launchableIn(catalog.value, run.subject)?.outputs ?? []
    const gave = gaveOf(run.outputs, specs)
    const [first] = Object.values(run.targets).flat()
    const fits = fitsAfter(
      gave,
      first?.kind ?? null,
      catalog.value.launchables,
      followersOf(runs.value, subjectKey(run.subject)),
    )
    return {
      gave,
      fits,
      any: fits.length === 0 ? anyOf(catalog.value.launchables) : [],
      history: historyOf(runs.value),
    }
  }, [catalog, runs, run])

  const gaveText = useGaveText(computed?.gave ?? [])

  const lines = useMemo((): ReadonlyArray<Line> => {
    if (computed === null) return []
    const needle = query.trim().toLowerCase()
    const matches = (fit: Fit) =>
      needle === "" ||
      text(fit.launchable.label).toLowerCase().includes(needle) ||
      fit.action.toLowerCase().includes(needle)
    const fitLine =
      (group: string) =>
      (fit: Fit): Line => ({
        _tag: "Fit",
        key: fit.action,
        group,
        fit,
      })
    const lists = computed.gave.filter((one) => one.count !== undefined)
    const kinds: ReadonlyArray<Line> = OR_KINDS.flatMap((kind): ReadonlyArray<Line> => {
      if (kind !== "each") return [{ _tag: "Kind", key: `kind:${kind}`, group: t("then.or"), kind }]
      // `For each <output>` only when the run returned a list.
      return lists.map((list) => ({
        _tag: "Kind",
        key: `kind:each:${list.name}`,
        group: t("then.or"),
        kind,
        each: list.name,
      }))
    }).filter(
      (line) =>
        needle === "" ||
        (line._tag === "Kind" &&
          (line.each === undefined
            ? t(`step.${line.kind}`)
            : t("step.forEachOf", { name: wordOf(line.each) })
          )
            .toLowerCase()
            .includes(needle)),
    )
    return [
      ...computed.fits.filter((fit) => fit.ready && matches(fit)).map(fitLine(t("then.ready"))),
      ...computed.fits.filter((fit) => !fit.ready && matches(fit)).map(fitLine(t("then.oneMore"))),
      ...computed.any.filter(matches).map(fitLine(t("then.anyAction"))),
      ...kinds,
    ]
  }, [computed, query, t, text])

  const choose = async (line: Line) => {
    if (pending) return
    const choice: ThenChoice =
      line._tag === "Kind"
        ? { _tag: "Kind", kind: line.kind, each: line.each }
        : {
            _tag: "Action",
            action: line.fit.action,
            name: line.fit.launchable.subject.name,
            inputs: Object.fromEntries(
              line.fit.inputs.flatMap((input) =>
                input.taken === null ? [] : [[input.input, input.taken] as const],
              ),
            ),
          }
    setPending(true)
    setFailure(null)
    const exit = await openBench({
      payload: {
        id: newDraftId(Date.now(), Math.random()),
        from: { _tag: "Run", run: source.open },
      },
    })
    if (Exit.isFailure(exit)) {
      setPending(false)
      setFailure(text(causeTextOf(exit.cause)))
      return
    }
    setAdding({ id: exit.value.id, choice })
  }

  const [first] = Object.values(run.targets).flat()
  const after = first === undefined ? text(run.label) : `${text(run.label)} · ${first.label}`

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("then.title")}
      description={
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="text-secondary">{t("then.after")}</span>
          <span className="truncate text-primary">{after}</span>
          {computed === null ? null : <span className="shrink-0 text-secondary">{gaveText}</span>}
        </span>
      }
      size="lg"
      footerStatus={<span className="text-small text-secondary">{t("then.keys")}</span>}
    >
      <div className="flex flex-col gap-3" aria-busy={pending}>
        {failed ? (
          <Banner tone="danger">
            <span className="flex items-center justify-between gap-3">
              <span>{t("then.error")}</span>
              <Button
                size="sm"
                onClick={() => {
                  refreshCatalog()
                  refreshRuns()
                }}
              >
                {t("list.tryAgain")}
              </Button>
            </span>
          </Banner>
        ) : !ready || computed === null ? (
          <div role="status" aria-label={t("then.choices")}>
            <SkeletonRow />
            <SkeletonRow />
            <SkeletonRow />
          </div>
        ) : (
          <>
            <SearchField value={query} onChange={setQuery} placeholder={t("then.search")} />
            {computed.fits.length === 0 ? (
              <p className="text-small text-secondary">{t("then.nothing")}</p>
            ) : null}
            {failure === null ? null : (
              <Banner tone="danger">
                <strong>{t("then.failed")}</strong> {failure}
              </Banner>
            )}
            {adding === null ? (
              <List
                aria-label={t("then.choices")}
                variant="plain"
                items={lines}
                getKey={(line) => line.key}
                grouped={(line) => line.group}
                onOpen={(line) => void choose(line)}
                renderRow={(line) => (
                  <button
                    type="button"
                    className="flex w-full min-w-0 items-center text-left"
                    disabled={pending}
                    onClick={() => void choose(line)}
                  >
                    {line._tag === "Fit" ? (
                      <FitLine
                        fit={line.fit}
                        gave={computed.gave}
                        estimate={computed.history.get(line.fit.action) ?? null}
                      />
                    ) : (
                      <KindLine kind={line.kind} each={line.each} />
                    )}
                  </button>
                )}
              />
            ) : (
              <Adding
                id={adding.id}
                choice={adding.choice}
                source={source}
                onFailed={() => {
                  setAdding(null)
                  setPending(false)
                  setFailure(text(WorkflowsMessages.text("list.openFailed")))
                }}
              />
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}

/** `t`, while it is mounted: the run's own page, the one run shown. */
const ThenKey = ({ onPress }: { readonly onPress: () => void }) => {
  useShortcut(
    {
      id: "workflows.then",
      keys: ["t"],
      scope: "target",
      group: WorkflowsMessages.text("kindPlural"),
      label: WorkflowsMessages.text("then.tooltip"),
      run: onPress,
    },
    [onPress],
  )
  return null
}

/**
 * `Then` on a finished run's header and its tile (`runActions`): the dialog of what comes next.
 * `t` opens it on the run's own page (on a wall of tiles, no tile takes the key).
 */
export const ThenButton = ({ run }: { readonly run: Run }) => {
  const t = useT(WorkflowsMessages)
  const [open, setOpen] = useState(false)
  const path = usePath()
  const press = useCallback(() => setOpen(true), [])
  if (!isEnded(run.status)) return null
  return (
    <>
      {routeOf(path) === `/runs/${run.id}` ? <ThenKey onPress={press} /> : null}
      <Tooltip content={<TextView text={WorkflowsMessages.text("then.tooltip")} />} shortcut="t">
        <Button size="sm" icon={Plus} onClick={() => setOpen(true)}>
          {t("then.button")}
        </Button>
      </Tooltip>
      {open ? <ThenDialog run={run} open={open} onOpenChange={setOpen} /> : null}
    </>
  )
}
