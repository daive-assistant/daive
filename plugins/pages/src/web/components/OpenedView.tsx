import type { MyScript } from "@daive/plugin-scripts/shared"
import { SCRIPT_KIND } from "@daive/plugin-scripts/shared"
import {
  type CompiledCode,
  type FormAnswer,
  formErrorText,
  outputsOf,
  type TemplateFile,
  type Values,
} from "@daive/plugin-templates/shared"
import { TemplateFrame } from "@daive/plugin-templates/web"
import { type Issue, isEnded, issueText, type TargetRef, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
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
  readonly message: Text
  readonly issues: ReadonlyArray<Issue>
}

const noRunAtom: ReturnType<typeof runAtom> = Atom.readable(() => AsyncResult.initial())

/** The run `id`, followed: whether it still goes, and what it gave once it succeeded. */
const useRun = (id: string | null) => {
  const read = useAtomValue(id === null ? noRunAtom : runAtom(id))
  const run = AsyncResult.isSuccess(read) ? read.value : null
  return {
    going:
      id !== null &&
      !AsyncResult.isFailure(read) &&
      (run === null || !(isEnded(run.status) || run.status === "interrupted")),
    outputs: run?.status === "succeeded" ? (run.outputs as Values) : null,
  }
}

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
  const launchNow = useLaunchNow()
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [sending, setSending] = useState(false)
  // Held outside of the render: two clicks before the next one are one answer.
  const busy = useRef(false)
  const [run, setRun] = useState<string | null>(null)
  const sent = useRun(run)

  /** Launches `one` on the page's target when it plugs onto it, else on nothing. */
  const start = async (one: MyScript, values: Values, ask: boolean) => {
    const on = target !== null && bindingOn(one, target.kind) !== undefined ? [target] : []
    const outcome = await launchNow({
      targets: on,
      subject: { kind: SCRIPT_KIND, name: one.name },
      prefill: { inputs: values },
      ask,
    })
    if (outcome._tag === "Refused") setRefusal({ message: outcome.message, issues: [] })
    return outcome._tag === "Launched" ? outcome.run : null
  }

  const answer = async (given: FormAnswer, mine: boolean) => {
    if (busy.current) return
    if (sent.going) {
      setRefusal({ message: PagesMessages.text("form.going"), issues: [] })
      return
    }
    if (!mine) {
      setRefusal({ message: PagesMessages.text("form.notMine"), issues: [] })
      return
    }
    if (given._tag === "Error") {
      setRefusal({ message: { literal: formErrorText(given.error) }, issues: [] })
      return
    }
    if (script === null) return
    const answers = outputsOf(view.outputs ?? [], given.outputs)
    const launch = scriptLaunchOf(document, view, script, answers.outputs)
    const issues = answers.issues.length > 0 ? answers.issues : launch.issues
    if (issues.length > 0) {
      setRefusal({ message: PagesMessages.text("form.refused"), issues })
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
  const [data, setData] = useState<Values | null>(null)
  useEffect(() => {
    if (read.outputs !== null) setData(read.outputs)
  }, [read.outputs])
  const readData = async (ask: boolean) => {
    if (source === null || busy.current) return
    if (source.issues.length > 0) {
      setRefusal({ message: PagesMessages.text("data.refused"), issues: source.issues })
      return
    }
    busy.current = true
    setAsking(true)
    setRefusal(null)
    const launched = await start(source.script, source.inputs, ask)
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

  const waitsForData = source !== null && data === null
  const loading = asking || read.going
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
