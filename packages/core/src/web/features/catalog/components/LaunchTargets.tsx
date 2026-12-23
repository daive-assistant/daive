import {
  type CatalogSnapshot,
  type Choices,
  type Launchable,
  type MenuContext,
  opensSessionOf,
  plan as planLaunch,
  type ReadRequest,
  type ReadState,
  readKeyOf,
  type TargetLookup,
  type TargetRef,
  type Text,
  Value,
} from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, DaiveLoader, Dialog, SchemaFields, serverNow, toast } from "@daive/sdk/ui"
import { failureTextOf, type LaunchInput } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Hourglass,
  Play,
  TriangleAlert,
} from "lucide-react"
import { type Dispatch, type SetStateAction, useEffect, useMemo, useRef, useState } from "react"
import { launchManyAtom } from "../../runs/index.ts"
import { launchQueueAtom, launchReadsAtom } from "../data/catalog.ts"
import { closeLaunch, launch } from "../data/launchStore.ts"
import { CatalogWebMessages } from "../messages.ts"
import {
  type BatchNeed,
  type BatchRow,
  batchNeedsOf,
  batchRowOf,
  batchStartOf,
  fieldIssuesOf,
  kindLabelOf,
  readsToStart,
  typedInputsOf,
  valuesOf,
} from "../model/launchModel.ts"
import { fieldsOf } from "./launchFields.ts"
import { SubjectTile } from "./SubjectTile.tsx"

const isValue = Schema.is(Value)

/** How many reads of the batch's targets run at the same time. */
const READS_AT_ONCE = 4
/** How many ready targets show before `… 9 more ready`. */
const READY_SHOWN = 2

/** One target of the batch, as its line shows it. */
interface TargetLine {
  readonly ref: TargetRef
  readonly label: string
  readonly title: string
  readonly row: BatchRow
}

/** A need of a target in a few words ("needs a branch"). */
const NeedWords = ({ need }: { readonly need: BatchNeed }) => {
  const t = useT(CatalogWebMessages)
  const show = useText()
  switch (need._tag) {
    case "branch":
      return <>{t("batch.need.branch")}</>
    case "workspace":
      return <>{t("batch.need.workspace")}</>
    case "unreadable":
      return <>{t("batch.need.unreadable")}</>
    case "input":
      return <>{t("batch.need.input", { input: show(need.input) })}</>
    case "queued":
      return <>{t("batch.need.queued")}</>
    case "other":
      return <>{t("batch.need.other")}</>
  }
}

/** One line of the targets: its reference, its title, how it stands; `Open alone` when it needs more. */
const TargetRow = ({
  line,
  onAlone,
}: {
  readonly line: TargetLine
  readonly onAlone: () => void
}) => {
  const t = useT(CatalogWebMessages)
  const { row } = line
  const Icon =
    row._tag === "Ready" ? CircleCheck : row._tag === "Reading" ? DaiveLoader : CircleAlert
  return (
    <li className="flex min-w-0 items-start gap-2 py-1.5" data-testid="batch-target">
      <Icon
        aria-hidden
        className={`mt-0.5 size-4 shrink-0 ${row._tag === "Ready" ? "text-success" : row._tag === "Reading" ? "animate-rock text-tertiary" : "text-waiting"}`}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 font-mono text-mono-sm text-primary">{line.label}</span>
          {line.title === "" || line.title === line.label ? null : (
            <span className="min-w-0 truncate text-body text-secondary">{line.title}</span>
          )}
          <span
            className={`ml-auto shrink-0 text-small ${row._tag === "Needs" ? "text-waiting" : "text-tertiary"}`}
          >
            {row._tag === "Ready" ? (
              t("batch.ready")
            ) : row._tag === "Reading" ? (
              t("batch.reading")
            ) : (
              <NeedWords need={row.need} />
            )}
          </span>
        </span>
        {row._tag !== "Needs" ? null : (
          <span className="flex min-w-0 items-center justify-between gap-3">
            <span className="min-w-0 text-small text-secondary">
              {row.why === null ? null : <TextView text={row.why} />}
            </span>
            <Button size="sm" variant="link" onClick={onAlone}>
              {t("batch.openAlone")}
            </Button>
          </span>
        )}
      </span>
    </li>
  )
}

/**
 * The launch dialog in batch mode (`LaunchInput.batch`): one run per target. What I type is the
 * same for all; what comes from a target is planned for each (`plan`), its reads four at a time.
 * Each target says whether it is ready, or what it needs with `Open alone`; the footer counts them,
 * says when the first and the last would start, and `Launch 11` launches exactly the ready ones in
 * one `LaunchMany`. A toast says what was added, and what was refused with `Show`.
 */
export const LaunchTargets = ({
  launchable,
  lookups,
  catalog,
  context,
  choices,
  setChoices,
  onLaunched,
}: {
  readonly launchable: Launchable
  /** The targets checked, read again, in the order of the list. */
  readonly lookups: ReadonlyArray<TargetLookup>
  readonly catalog: CatalogSnapshot
  readonly context: MenuContext
  readonly choices: Choices
  readonly setChoices: Dispatch<SetStateAction<Choices>>
  /** `LaunchInput.onLaunched`, once per run. */
  readonly onLaunched: LaunchInput["onLaunched"]
}) => {
  const t = useT(CatalogWebMessages)
  const show = useText()
  const [reads, setReads] = useState<Readonly<Record<string, ReadState>>>({})
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<Text | null>(null)
  const [everyRow, setEveryRow] = useState(false)
  const readMany = useAtomSet(launchReadsAtom, { mode: "promiseExit" })
  const launchMany = useAtomSet(launchManyAtom, { mode: "promiseExit" })
  const queueRead = useAtomValue(launchQueueAtom)
  const queueView = AsyncResult.isSuccess(queueRead) ? queueRead.value : null

  const found = useMemo(
    () => lookups.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
    [lookups],
  )
  const [firstLookup] = lookups
  const kind =
    firstLookup === undefined
      ? ""
      : firstLookup._tag === "Found"
        ? firstLookup.snapshot.ref.kind
        : firstLookup.ref.kind
  const typed = useMemo(() => typedInputsOf(launchable, kind), [launchable, kind])
  const plans = useMemo(
    () =>
      found.map((snapshot) =>
        planLaunch({
          launchable,
          targets: [snapshot],
          kinds: context.kinds,
          workspaces: context.workspaces,
          reads,
          choices,
        }),
      ),
    [found, launchable, context, reads, choices],
  )

  // The reads the plans ask for, each once, four calls at a time: marked pending at once.
  const waiting = useRef<Array<ReadonlyArray<ReadRequest>>>([])
  const inflight = useRef(0)
  const pump = useRef<() => void>(() => {})
  pump.current = () => {
    while (inflight.current < READS_AT_ONCE) {
      const next = waiting.current.shift()
      if (next === undefined) return
      inflight.current += 1
      void readMany({ payload: { reads: next } }).then((exit) => {
        inflight.current -= 1
        const failed: ReadState = {
          _tag: "Failed",
          reason: failureTextOf(exit) ?? CatalogWebMessages.text("readFailed"),
        }
        setReads((known) => ({
          ...known,
          ...(Exit.isSuccess(exit)
            ? Object.fromEntries(exit.value.map((result) => [result.key, result.state]))
            : Object.fromEntries(next.map((one) => [readKeyOf(one), failed]))),
        }))
        pump.current()
      })
    }
  }
  useEffect(() => {
    const seen = new Set<string>()
    const wanted = plans
      .map((one) =>
        readsToStart(one, reads).filter((request) => {
          const key = readKeyOf(request)
          if (seen.has(key)) return false
          seen.add(key)
          return true
        }),
      )
      .filter((one) => one.length > 0)
    if (wanted.length === 0) return
    setReads((known) => ({
      ...known,
      ...Object.fromEntries([...seen].map((key) => [key, { _tag: "Pending" } as const])),
    }))
    waiting.current.push(...wanted)
    pump.current()
  }, [plans, reads])

  const lines: ReadonlyArray<TargetLine> = lookups.map((lookup) => {
    if (lookup._tag === "Gone") {
      return {
        ref: lookup.ref,
        label: lookup.ref.id,
        title: "",
        row: { _tag: "Needs", need: { _tag: "unreadable" }, why: lookup.reason },
      }
    }
    const at = found.indexOf(lookup.snapshot)
    const planned = plans[at]
    return {
      ref: lookup.snapshot.ref,
      label: lookup.snapshot.label,
      title: lookup.snapshot.title,
      row:
        planned === undefined
          ? { _tag: "Reading" }
          : batchRowOf(planned, launchable, catalog, typed),
    }
  })
  const ready = lines.filter((line) => line.row._tag === "Ready").length
  const reading = lines.filter((line) => line.row._tag === "Reading").length
  // What I type for all and have not typed yet.
  const missing = (plans[0]?.needs ?? []).flatMap((need) =>
    need._tag === "Input" && need.issue === null && typed.has(need.name)
      ? [launchable.inputs.find((one) => one.name === need.name)?.label ?? literal(need.name)]
      : [],
  )
  // What launches: one request per ready plan, with the target each is for.
  const requests = plans.flatMap((one, at) => {
    const target = found[at]
    return one.request === null || target === undefined
      ? []
      : [{ request: one.request, ref: target.ref, plan: one }]
  })
  const start = useMemo(
    () =>
      queueView === null || requests.length === 0
        ? null
        : batchStartOf(
            queueView,
            launchable,
            requests.flatMap(({ plan, request }) =>
              plan.placement === null
                ? []
                : [{ placement: plan.placement, targets: request.targets }],
            ),
            serverNow(),
            opensSessionOf(catalog.actionKinds, launchable.subject.kind),
          ),
    // `requests` follows the plans.
    [queueView, launchable, plans, catalog],
  )

  const fieldLabel = (of: string, field: string) =>
    catalog.targetKinds.find((one) => one.kind === of)?.fields.find((one) => one.name === field)
      ?.label ?? null
  const first = plans[0]
  const fields =
    first === undefined
      ? []
      : fieldsOf(launchable, first, found.slice(0, 1), reads, fieldLabel).filter((field) =>
          typed.has(field.name),
        )
  const values = first === undefined ? {} : valuesOf(first)
  const fieldIssues =
    first === undefined
      ? {}
      : Object.fromEntries(
          Object.entries(fieldIssuesOf(first))
            // `person.age` is told on the field of `person`.
            .filter(([at]) => typed.has(at.split(".")[0] ?? at))
            .map(([name, issue]) => [name, <TextView key={name} text={issue} />]),
        )

  const blocked: string | null =
    reading > 0
      ? t("batch.readingOf", { done: lines.length - reading, n: lines.length })
      : missing.length > 0
        ? t("missing", { items: missing.map((one) => show(one)).join(" · ") })
        : requests.length === 0
          ? t("batch.noneReady")
          : null

  const submit = async () => {
    if (blocked !== null || busy) return
    setBusy(true)
    setRefused(null)
    const sent = requests
    const exit = await launchMany({
      payload: { requests: sent.map((one) => one.request), start: { _tag: "InTurn" } },
    })
    setBusy(false)
    if (Exit.isFailure(exit)) {
      setRefused(failureTextOf(exit) ?? CatalogWebMessages.text("refused"))
      return
    }
    const { launched, refused: no } = exit.value
    for (const run of launched) onLaunched?.(run)
    closeLaunch()
    const back = no.flatMap((one) => {
      const ref = sent[one.index]?.ref
      return ref === undefined ? [] : [ref]
    })
    toast(
      no.length === 0
        ? { tone: "success", title: t("batch.added", { n: launched.length }) }
        : {
            tone: "waiting",
            title: t("batch.addedRefused", { n: launched.length, refused: no.length }),
            action: {
              label: t("batch.show"),
              onClick: () =>
                launch({
                  targets: back,
                  subject: launchable.subject,
                  ...(back.length > 1 ? { batch: true } : {}),
                }),
            },
          },
    )
  }

  // Mod+Enter launches from anywhere in the dialog.
  const submitRef = useRef(submit)
  submitRef.current = submit
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.isComposing) return
      event.preventDefault()
      void submitRef.current()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  // The targets that need more, all; the ready ones, the first two until I ask for the rest.
  const readyLines = lines.filter((line) => line.row._tag === "Ready")
  const hiddenReady = everyRow ? [] : readyLines.slice(READY_SHOWN)
  const shownLines = lines.filter((line) => !hiddenReady.includes(line))
  const kindInfo = catalog.targetKinds.find((one) => one.kind === kind)
  const title = t("batch.title", {
    action: show(launchable.label),
    targets: t("batch.targetCount", {
      n: lookups.length,
      kind: kindInfo === undefined ? "" : show(kindInfo.plural).toLowerCase(),
    }),
  })
  const counts = [
    t("batch.count", { n: lines.length, ready }),
    ...batchNeedsOf(lines.map((line) => line.row)).map(({ need, n }) =>
      t("batch.countOf", {
        n,
        need: need._tag,
        input: need._tag === "input" ? show(need.input) : "",
      }),
    ),
  ].join(" · ")

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeLaunch()
      }}
      size="lg"
      tile={
        <SubjectTile
          subject={launchable.subject}
          label={show(kindLabelOf(catalog, launchable.subject))}
        />
      }
      title={title}
      footerStatus={
        <span className="flex min-w-0 flex-col gap-0.5" data-testid="batch-readiness">
          <span className="truncate text-small text-secondary">{counts}</span>
          {blocked !== null ? (
            <span className="flex min-w-0 items-center gap-1.5 text-waiting">
              {reading > 0 ? (
                <Hourglass aria-hidden className="size-4 shrink-0" />
              ) : (
                <CircleDashed aria-hidden className="size-4 shrink-0" />
              )}
              <span className="min-w-0 truncate">{blocked}</span>
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-1.5 text-success">
              <CircleCheck aria-hidden className="size-4 shrink-0" />
              <span className="min-w-0 truncate">
                {start === null || start.first === null
                  ? t("batch.inLine")
                  : start.last === null || requests.length === 1
                    ? t("batch.startsFirst", { first: start.first })
                    : t("batch.startsAround", { first: start.first, last: start.last })}
              </span>
            </span>
          )}
        </span>
      }
      footer={
        <>
          <Button variant="secondary" onClick={closeLaunch}>
            {t("cancel")}
          </Button>
          <Button
            variant="primary"
            icon={Play}
            pending={busy}
            disabledReason={blocked ?? undefined}
            onClick={() => void submit()}
            shortcut="mod+enter"
            showShortcut
          >
            {busy ? t("launching") : t("batch.launch", { n: requests.length })}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {fields.length === 0 ? null : (
          <div className="flex flex-col gap-2">
            <SchemaFields
              fields={fields}
              values={values}
              issues={fieldIssues}
              onChange={(name, value) => {
                if (!isValue(value)) return
                setChoices((now) => ({ ...now, inputs: { ...now.inputs, [name]: value } }))
              }}
            />
            <p className="text-small text-tertiary">{t("batch.typed")}</p>
          </div>
        )}
        <section aria-label={t("batch.targets")} className="flex min-w-0 flex-col gap-1">
          <span className="text-body font-medium text-primary">{t("batch.targets")}</span>
          <ul className="flex flex-col divide-y divide-subtle">
            {shownLines.map((line) => (
              <TargetRow
                key={`${line.ref.kind}:${line.ref.id}`}
                line={line}
                onAlone={() => launch({ targets: [line.ref], subject: launchable.subject })}
              />
            ))}
          </ul>
          {hiddenReady.length === 0 ? null : (
            <Button
              size="sm"
              variant="ghost"
              className="self-start"
              onClick={() => setEveryRow(true)}
            >
              {t("batch.more", { n: hiddenReady.length })}
            </Button>
          )}
        </section>
        {refused === null ? null : (
          <Banner tone="danger" icon={TriangleAlert}>
            <TextView text={refused} />
          </Banner>
        )}
      </form>
    </Dialog>
  )
}
