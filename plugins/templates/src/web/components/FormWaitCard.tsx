import { issueText, type KindWait, Refused, type RunSummary, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, IssueList, Skeleton, Spinner } from "@daive/sdk/ui"
import { causeTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowRight, LayoutTemplate, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { TemplatesMessages } from "../../messages.ts"
import type { FormAnswer } from "../../shared/template.ts"
import { answerFormAtom, formRenderAtom } from "../data/atoms.ts"
import { TemplateFrame } from "./TemplateFrame.tsx"

interface Refusal {
  readonly message: Text
  readonly issues: ReadonlyArray<Text>
}

/**
 * A form or a page a run shows, where the core lists what the run waits on, a workflow's included:
 * the view, and my answer. A form answers by its own button; a page has « Continue ». What a form
 * gave wrong is said under it, and it stays as I filled it in.
 */
export const FormWaitCard = ({
  run,
  wait,
}: {
  readonly run: RunSummary
  readonly wait: KindWait
}) => {
  const t = useT(TemplatesMessages)
  const read = useAtomValue(formRenderAtom(run.id))
  const send = useAtomSet(answerFormAtom, { mode: "promiseExit" })
  const [state, setState] = useState<"open" | "sending" | "sent">("open")
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const answer = async (given: FormAnswer, mine: boolean) => {
    if (state !== "open") return
    if (!mine) {
      setRefusal({ message: TemplatesMessages.text("form.notMine"), issues: [] })
      return
    }
    setState("sending")
    setRefusal(null)
    const exit = await send({ payload: { run: run.id, answer: given } })
    if (Exit.isSuccess(exit)) {
      setState("sent")
      return
    }
    const error = Option.getOrNull(Cause.findErrorOption(exit.cause))
    const issues = error instanceof Refused ? (error.issues ?? []) : []
    setRefusal({ message: causeTextOf(exit.cause), issues: issues.map(issueText) })
    setState("open")
  }
  const page = AsyncResult.isSuccess(read) && read.value.outputs === null
  return (
    <section
      aria-label={AsyncResult.isSuccess(read) ? read.value.title : t("kind")}
      data-testid="template-form"
      className="flex w-full min-w-0 flex-col gap-2"
    >
      <span className="flex items-center gap-2 font-medium text-primary">
        <LayoutTemplate aria-hidden className="size-4 shrink-0 text-tertiary" />
        <TextView text={wait.reason} />
      </span>
      {AsyncResult.isFailure(read) ? (
        <Banner tone="danger" icon={TriangleAlert}>
          <TextView text={causeTextOf(read.cause)} />
        </Banner>
      ) : !AsyncResult.isSuccess(read) ? (
        <Skeleton className="h-60 w-full rounded-xl" />
      ) : read.value.content._tag !== "View" ? null : (
        <div className="overflow-hidden rounded-xl border border-default bg-raised">
          <TemplateFrame
            code={read.value.content.code}
            title={read.value.title}
            inputs={read.value.inputs}
            data={read.value.data}
            fit="content"
            onAnswer={(given, mine) => void answer(given, mine)}
          />
        </div>
      )}
      {refusal === null ? null : (
        <Banner tone="danger" icon={TriangleAlert}>
          <TextView text={refusal.message} />
          <IssueList issues={refusal.issues.map((one, at) => <TextView key={at} text={one} />)} />
        </Banner>
      )}
      {state === "open" ? null : (
        <p role="status" className="flex items-center gap-2 text-small text-secondary">
          {state === "sending" ? <Spinner size={14} /> : null}
          {t(state === "sending" ? "form.sending" : "form.sent")}
        </p>
      )}
      {page ? (
        <div className="flex justify-end">
          <Button
            variant="primary"
            size="sm"
            icon={ArrowRight}
            disabled={state !== "open"}
            onClick={() => void answer({ _tag: "Success", outputs: {} }, true)}
          >
            {t("form.continue")}
          </Button>
        </div>
      ) : null}
    </section>
  )
}
