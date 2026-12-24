import type { MyScript } from "@daive/plugin-scripts/shared"
import { SCRIPT_KIND } from "@daive/plugin-scripts/shared"
import {
  type CompiledCode,
  type FormAnswer,
  formErrorText,
  isForm,
  outputsOf,
  type TemplateFile,
  type Values,
} from "@daive/plugin-templates/shared"
import { TemplateFrame } from "@daive/plugin-templates/web"
import {
  type Issue,
  isEnded,
  issueText,
  type PageReading,
  type Run,
  type TargetRef,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, IssueList, Skeleton, Spinner } from "@daive/sdk/ui"
import { runAtom, useLaunchNow } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { Play, RefreshCw, TriangleAlert } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { PagesMessages } from "../../messages.ts"
import { bindingOn, dataLaunchOf, scriptLaunchOf } from "../../shared/link.ts"
import type { PageDocument } from "../../shared/page.ts"
import { RunPanel } from "./RunPanel.tsx"

interface Refusal {
  /** What was not launched: my answers, or the reading of the data. */
  readonly of: "form" | "data"
  readonly message: Text
  readonly issues: ReadonlyArray<Issue>
}

const noRunAtom: ReturnType<typeof runAtom> = Atom.readable(() => AsyncResult.initial())

/** The run `id`, followed: whether it still goes, the run once it succeeded, else why it did not. */
const useRun = (id: string | null) => {
  const read = useAtomValue(id === null ? noRunAtom : runAtom(id))
  const run = AsyncResult.isSuccess(read) ? read.value : null
  const lost = AsyncResult.isFailure(read)
  return {
    going:
      id !== null &&
      !lost &&
      (run === null || !(isEnded(run.status) || run.status === "interrupted")),
    succeeded: run?.status === "succeeded" ? run : null,
    failure: lost ? PagesMessages.text("run.lost") : run === null ? null : failureOf(run),
  }
}

const failureOf = (run: Run): Text | null =>
  run.status === "failed"
    ? (run.error ?? PagesMessages.text("run.failed"))
    : run.status === "interrupted"
      ? PagesMessages.text("run.interrupted")
      : run.status === "cancelled"
        ? PagesMessages.text("run.stopped")
        : null

const Refused = ({ refusal }: { readonly refusal: Refusal }) => (
  <Banner tone="danger" icon={TriangleAlert}>
    <TextView text={refusal.message} />
    <IssueList
      issues={refusal.issues.map((one, at) => <TextView key={at} text={issueText(one)} />)}
    />
  </Banner>
)

/**
 * A page at work: its view in the frame of Templates, where its code reaches nothing, and what its
 * script does. The view launches nothing: it gives an answer, which counts only just after a
 * gesture of mine; it is checked against what the form declares, then against the inputs of the
 * script, which is launched as I launch it from anywhere (the core plans it again, and Scripts asks
 * what it always asks). The form stays as I filled it in, its run under it.
 *
 * A view that only shows may ask for its data again, even by itself (a timer): its script is then
 * launched under the rules of the page's opening, only as I approved it, one run at a time, never
 * while the page is hidden. What it shows stays until the new data is there.
 */
export const OpenedView = ({
  title,
  document,
  view,
  code,
  script,
  scripts,
  inputs,
  target,
}: {
  readonly title: string
  readonly document: PageDocument
  readonly view: TemplateFile
  readonly code: CompiledCode
  readonly script: MyScript | null
  readonly scripts: ReadonlyArray<MyScript>
  readonly inputs: Values
  readonly target: TargetRef | null
}) => {
  const t = useT(PagesMessages)
  const words = useText()
  const launchNow = useLaunchNow()
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [sending, setSending] = useState(false)
  // Held outside of the render: two clicks before the next one are one answer.
  const busy = useRef(false)
  const [run, setRun] = useState<string | null>(null)
  const sent = useRun(run)

  /** Launches `one` on the page's target when it plugs onto it, else on nothing. */
  const start = async (
    one: MyScript,
    values: Values,
    ask: boolean,
    reading?: PageReading,
  ): Promise<string | null> => {
    const on = target !== null && bindingOn(one, target.kind) !== undefined ? [target] : []
    const outcome = await launchNow({
      targets: on,
      subject: { kind: SCRIPT_KIND, name: one.name },
      prefill: { inputs: values },
      ask,
      ...(reading === undefined ? {} : { reading }),
    })
    const of = reading === undefined ? "form" : "data"
    if (outcome._tag === "Refused") setRefusal({ of, message: outcome.message, issues: [] })
    else if (outcome._tag === "NotLaunched" && !ask && reading?.reason === "refresh") {
      setRefusal({ of, message: PagesMessages.text("data.refused"), issues: [] })
    }
    return outcome._tag === "Launched" ? outcome.run : null
  }

  const answer = async (given: FormAnswer, mine: boolean) => {
    if (busy.current) return
    if (sent.going) {
      setRefusal({ of: "form", message: PagesMessages.text("form.going"), issues: [] })
      return
    }
    if (!mine) {
      setRefusal({ of: "form", message: PagesMessages.text("form.notMine"), issues: [] })
      return
    }
    if (given._tag === "Error") {
      setRefusal({ of: "form", message: { literal: formErrorText(given.error) }, issues: [] })
      return
    }
    if (script === null) return
    const answers = outputsOf(view.outputs ?? [], given.outputs)
    const launch = scriptLaunchOf(document, view, script, answers.outputs)
    const issues = answers.issues.length > 0 ? answers.issues : launch.issues
    if (issues.length > 0) {
      setRefusal({ of: "form", message: PagesMessages.text("form.refused"), issues })
      return
    }
    busy.current = true
    setSending(true)
    setRefusal(null)
    const launched = await start(script, launch.inputs, true)
    if (launched !== null) setRun(launched)
    busy.current = false
    setSending(false)
  }

  const source = dataLaunchOf(document, view, script, scripts, inputs)
  const [reading, setReading] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const read = useRun(reading)
  const loading = asking || read.going
  // The last run that gave the data: shown until the next one has given its own.
  const [kept, setKept] = useState<Run | null>(null)
  useEffect(() => {
    if (read.succeeded !== null) setKept(read.succeeded)
  }, [read.succeeded])
  const shown = read.succeeded ?? kept
  const data = shown === null ? null : (shown.outputs as Values)
  const readData = async (ask: boolean, force = false) => {
    if (source === null || busy.current || loading) return
    if (source.issues.length > 0) {
      setRefusal({ of: "data", message: PagesMessages.text("data.refused"), issues: source.issues })
      return
    }
    busy.current = true
    setAsking(true)
    setRefusal(null)
    const reason = data === null ? "open" : "refresh"
    const launched = await start(source.script, source.inputs, ask, { reason, force })
    if (launched !== null) setReading(launched)
    busy.current = false
    setAsking(false)
  }
  // Once, as the page opens: a script I approved, which asks me nothing. Any other waits for me.
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current) return
    opened.current = true
    if (source?.script.approved === true) void readData(false)
  })

  // What the view asked for while the page was hidden (`force` or not): read once, when I am back.
  const held = useRef<boolean | null>(null)
  const refresh = (force: boolean, mine: boolean) => {
    if (source === null || busy.current || loading) return
    if (window.document.visibilityState !== "visible") {
      held.current = force || held.current === true
    } else if (source.script.approved) void readData(mine, force)
    else {
      const message = PagesMessages.text("data.notApproved", { script: source.script.name })
      setRefusal({ of: "data", message, issues: [] })
    }
  }
  const refreshing = useRef(refresh)
  refreshing.current = refresh
  useEffect(() => {
    const page = window.document
    const back = () => {
      const force = held.current
      if (page.visibilityState !== "visible" || force === null) return
      held.current = null
      refreshing.current(force, false)
    }
    page.addEventListener("visibilitychange", back)
    return () => page.removeEventListener("visibilitychange", back)
  }, [])

  const waitsForData = source !== null && data === null
  const refused =
    refusal?.of === "data"
      ? [refusal.message, ...refusal.issues.map(issueText)].map(words).join(" ")
      : null
  const refreshError = refused ?? (read.failure === null ? null : words(read.failure))
  const refreshable = source !== null && !isForm(view)
  return (
    <div className="flex flex-col gap-4">
      {source === null || (waitsForData && !loading) ? null : (
        <div className="flex min-h-8 items-center justify-end gap-2 text-small text-secondary">
          {loading ? (
            <span role="status" className="flex items-center gap-2">
              <Spinner size={14} />
              {t("data.reading")}
            </span>
          ) : null}
          {data === null ? null : (
            <Button
              size="sm"
              variant="ghost"
              icon={RefreshCw}
              disabled={loading}
              onClick={() => void readData(true)}
            >
              {t("data.refresh")}
            </Button>
          )}
        </div>
      )}
      {waitsForData && !loading && reading === null ? (
        <Banner
          tone="info"
          icon={Play}
          actions={
            <Button size="sm" variant="primary" icon={Play} onClick={() => void readData(true)}>
              {t("data.run")}
            </Button>
          }
        >
          {t(source.script.approved ? "data.toRun" : "data.notApproved", {
            script: source.script.name,
          })}
        </Banner>
      ) : null}
      {reading === null ? null : (
        <RunPanel key={reading} id={reading} outputs={source?.script.outputs ?? []} data />
      )}
      {waitsForData && !loading && reading !== null ? (
        <div>
          <Button size="sm" icon={RefreshCw} onClick={() => void readData(true)}>
            {t("data.again")}
          </Button>
        </div>
      ) : null}
      {waitsForData ? (
        loading ? (
          <Skeleton className="h-60 w-full rounded-xl" />
        ) : null
      ) : (
        <div className="overflow-hidden rounded-xl border border-default bg-raised">
          <TemplateFrame
            code={code}
            title={title}
            inputs={inputs}
            data={data ?? {}}
            fit="content"
            onAnswer={(given, mine) => void answer(given, mine)}
            {...(refreshable
              ? {
                  refresh: {
                    refreshing: loading,
                    at: shown?.endedAt ?? null,
                    error: loading ? null : refreshError,
                  },
                  onRefresh: refresh,
                }
              : {})}
          />
        </div>
      )}
      {refusal === null ? null : <Refused refusal={refusal} />}
      {sending ? (
        <p role="status" className="flex items-center gap-2 text-small text-secondary">
          <Spinner size={14} />
          {t("form.sending")}
        </p>
      ) : null}
      {run === null ? null : <RunPanel key={run} id={run} outputs={script?.outputs ?? []} />}
    </div>
  )
}
