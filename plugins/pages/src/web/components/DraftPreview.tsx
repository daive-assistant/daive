import {
  type Compilation,
  type FormAnswer,
  formErrorText,
  isForm,
  samplesOf,
} from "@daive/plugin-templates/shared"
import { TemplateFrame } from "@daive/plugin-templates/web"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, CodeBlock, EmptyState, Select, Skeleton } from "@daive/sdk/ui"
import { causeTextOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { FlaskConical, PanelsTopLeft, TriangleAlert } from "lucide-react"
import { useRef, useState } from "react"
import { PagesMessages } from "../../messages.ts"
import type { DraftView } from "../../shared/rpcs.ts"
import { draftViewAtom } from "../data/atoms.ts"
import { NotCompiled } from "./states.tsx"

/**
 * The draft's view as it is now, on one of its samples: it follows what Claude writes. Nothing is
 * launched from here: what the form gives shows, as its script would get it.
 */
export const DraftPreview = ({
  id,
  title,
  view,
}: {
  readonly id: string
  readonly title: string
  readonly view: DraftView | null
}) => {
  const t = useT(PagesMessages)
  if (view === null || view.file === null) {
    return (
      <EmptyState
        size="section"
        framed
        icon={PanelsTopLeft}
        title={t("preview.empty")}
        description={t("preview.emptyHelp")}
      />
    )
  }
  return <Shown id={id} title={title} view={view} />
}

const Shown = ({
  id,
  title,
  view,
}: {
  readonly id: string
  readonly title: string
  readonly view: DraftView
}) => {
  const t = useT(PagesMessages)
  const read = useAtomValue(draftViewAtom(`${view.digest} ${id}`))
  // While the next code is compiled, the one before stays: the preview does not blink.
  const last = useRef<Compilation | null>(null)
  if (AsyncResult.isSuccess(read)) last.current = read.value
  const samples = samplesOf(view.files).filter((one) => one.sample !== null)
  const [picked, setPicked] = useState<string | null>(null)
  const sample = samples.find((one) => one.name === picked) ?? samples[0]
  const [answer, setAnswer] = useState<FormAnswer | null>(null)
  if (AsyncResult.isFailure(read)) {
    return (
      <Banner tone="danger" icon={TriangleAlert}>
        <TextView text={causeTextOf(read.cause)} />
      </Banner>
    )
  }
  const now = last.current
  if (now === null) {
    return <Skeleton className="h-80 w-full rounded-xl" />
  }
  if (now._tag === "Failed") return <NotCompiled failed={now} />
  const form = view.file !== null && isForm(view.file)
  return (
    <div className="flex flex-col gap-4" data-testid="page-preview">
      <div className="flex flex-wrap items-center gap-2 text-small text-secondary">
        <FlaskConical aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">{t(form ? "preview.form" : "preview.view")}</span>
        {samples.length < 2 ? null : (
          <Select
            size="sm"
            aria-label={t("preview.sample")}
            value={sample?.name ?? null}
            options={samples.map((one) => ({ value: one.name, label: one.name }))}
            onChange={(next) => {
              setPicked(next)
              setAnswer(null)
            }}
          />
        )}
      </div>
      <div className="overflow-hidden rounded-xl border border-default bg-raised">
        <TemplateFrame
          code={now.code}
          title={title}
          inputs={sample?.sample?.inputs ?? {}}
          data={sample?.sample?.data ?? {}}
          fit="content"
          onAnswer={(given) => setAnswer(given)}
        />
      </div>
      {answer === null ? null : answer._tag === "Error" ? (
        <Banner tone="danger" icon={TriangleAlert}>
          {formErrorText(answer.error)}
        </Banner>
      ) : (
        <section role="status" className="flex flex-col gap-2">
          <p className="text-small text-secondary">{t("preview.answer")}</p>
          <CodeBlock language="json" code={JSON.stringify(answer.outputs, null, 2)} />
        </section>
      )}
    </div>
  )
}
