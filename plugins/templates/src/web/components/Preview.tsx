import type { MyScript } from "@daive/plugin-scripts/shared"
import { type Issue, isEnded, issueText } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Disclosure,
  EmptyState,
  IssueList,
  SchemaFields,
  Select,
  Skeleton,
  Spinner,
} from "@daive/sdk/ui"
import { causeTextOf, hrefOf, inputFieldsOf, LaunchButton, RunWaits, runAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, Eye, Save, TriangleAlert } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { TemplatesMessages } from "../../messages.ts"
import type { CompiledCode } from "../../shared/frame.ts"
import { inputsOf, outputsOf, scriptInputs } from "../../shared/issues.ts"
import { markdownProblems, parseMarkdown, renderMarkdown, scopeOf } from "../../shared/markdown.ts"
import type { Problem } from "../../shared/rpcs.ts"
import {
  type FormAnswer,
  formErrorText,
  markdownOf,
  samplesOf,
  type TemplateFile,
  type Values,
} from "../../shared/template.ts"
import { noPreviewAtom, previewAtom } from "../data/atoms.ts"
import { defaultsOf, firstSample } from "../model/description.ts"
import { MarkdownText } from "./MarkdownText.tsx"
import { TemplateFrame } from "./TemplateFrame.tsx"

const NO_SAMPLE = "*"
const LAST_RUN = "**"

/** What a preview shows with: a sample's values, or what my last run of the script gave. */
interface Shown {
  readonly inputs: Values
  readonly data: Values
  /** What is wrong with the inputs, which the view then does not get. */
  readonly issues: ReadonlyArray<Issue>
}

/**
 * The preview of what the editor shows: its code compiled as it changes, and its values. A Markdown
 * template (`text`) has nothing to compile: what it gives is made here, as a run makes it.
 */
export const usePreview = (
  key: string,
  digest: string,
  file: TemplateFile | null,
  files: ReadonlyArray<{ readonly path: string; readonly content: string }>,
) => {
  const text = useMemo(() => markdownOf(file, files), [file, files])
  const read = useAtomValue(text === null ? previewAtom(`${digest} ${key}`) : noPreviewAtom)
  // The last that compiled stays while the next one does, or cannot.
  const [last, setLast] = useState<{ readonly code: CompiledCode; readonly digest: string } | null>(
    null,
  )
  const now = AsyncResult.isSuccess(read) ? read.value : null
  useEffect(() => {
    if (now?._tag === "Compiled") setLast({ code: now.code, digest: now.digest })
  }, [now])

  const samples = useMemo(() => samplesOf(files), [files])
  const [picked, setPicked] = useState<string | null>(null)
  const [typed, setTyped] = useState<Values>({})
  const [run, setRun] = useState<string | null>(null)
  const [given, setGiven] = useState<Values | null>(null)
  const source = picked ?? firstSample(samples) ?? NO_SAMPLE
  const sample = samples.find((one) => one.name === source)?.sample ?? null
  const specs = file?.inputs ?? []
  const values: Values = { ...defaultsOf(specs), ...sample?.inputs, ...typed }
  const checked = inputsOf(specs, values)
  const shown: Shown = {
    ...checked,
    data: (source === LAST_RUN ? given : sample?.data) ?? {},
  }
  return {
    text,
    code: last?.code ?? null,
    /** The code on the screen is not the one of now, which has problems. */
    stale: last !== null && now?._tag === "Failed",
    compiling: text === null && (AsyncResult.isInitial(read) || read.waiting),
    failure: AsyncResult.isFailure(read) ? causeTextOf(read.cause) : null,
    problems: (now?._tag === "Failed" ? now.problems : []) as ReadonlyArray<Problem>,
    samples: samples.map((one) => one.name),
    source,
    pick: (name: string) => {
      setPicked(name)
      // Another sample brings its own inputs; my run keeps those I gave it.
      if (name !== LAST_RUN) setTyped({})
    },
    values,
    type: (name: string, value: unknown) =>
      setTyped((held) => ({ ...held, [name]: (value ?? null) as Values[string] })),
    shown,
    run,
    launched: setRun,
    ran: (data: Values) => {
      setGiven(data)
      setPicked(LAST_RUN)
    },
    hasRun: given !== null,
  }
}
export type PreviewState = ReturnType<typeof usePreview>

/** The text a Markdown template gives with what the preview shows it with. */
const GivenText = ({
  text,
  file,
  script,
  shown,
}: {
  readonly text: string
  readonly file: TemplateFile | null
  readonly script: MyScript | null
  readonly shown: Shown
}) => {
  const t = useT(TemplatesMessages)
  const template = useMemo(() => parseMarkdown(text), [text])
  const wrong = useMemo(
    () =>
      file === null
        ? template.problems.length > 0
        : markdownProblems(template, scopeOf(file, script)).length > 0,
    [template, file, script],
  )
  const values = JSON.stringify([shown.inputs, shown.data])
  const made = useMemo(() => renderMarkdown(template, shown), [template, values])
  return (
    <div className="h-full overflow-y-auto bg-raised">
      {wrong ? (
        <p className="flex items-center gap-1.5 border-b border-warning-line bg-warning-soft px-3 py-1.5 text-small text-warning">
          <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
          {t("markdown.hasProblems")}
        </p>
      ) : null}
      {made._tag === "Text" ? (
        <MarkdownText text={made.text} />
      ) : (
        <div className="p-4">
          <Banner tone="danger" icon={TriangleAlert}>
            <span className="font-medium">{t("markdown.notMade")}</span>
            <span className="block break-words">
              <TextView text={made.message} />
            </span>
          </Banner>
        </div>
      )}
    </div>
  )
}

/** The run of the script under way or over: what it asks, how it ended; its outputs to `onGiven`. */
const DataRun = ({
  id,
  onGiven,
}: {
  readonly id: string
  readonly onGiven: (data: Values) => void
}) => {
  const t = useT(TemplatesMessages)
  const read = useAtomValue(runAtom(id))
  const run = AsyncResult.isSuccess(read) ? read.value : null
  const succeeded = run?.status === "succeeded"
  useEffect(() => {
    if (run !== null && succeeded) onGiven(run.outputs)
  }, [succeeded, id])
  if (succeeded) return null
  const open = (
    <Button variant="ghost" size="sm" icon={ArrowUpRight} href={hrefOf(`/runs/${id}`)}>
      {t("preview.openRun")}
    </Button>
  )
  if (run !== null && (isEnded(run.status) || run.status === "interrupted")) {
    return (
      <Banner tone="danger" icon={TriangleAlert} actions={open}>
        {t("preview.runFailed")}
        {run.error === null ? null : (
          <span className="block break-words">
            <TextView text={run.error} />
          </span>
        )}
      </Banner>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className="flex items-center gap-2 text-small text-secondary">
        <Spinner size={14} />
        {t("preview.running")}
        <span className="ml-auto">{open}</span>
      </p>
      <RunWaits run={id} compact />
    </div>
  )
}

/**
 * Beside the code: the view as the code of now draws it, or the text a Markdown template gives, with a sample, what I type in its inputs,
 * or what my script gives when I run it.
 */
export const Preview = ({
  preview,
  title,
  file,
  script,
  onKeep,
}: {
  readonly preview: PreviewState
  readonly title: string
  readonly file: TemplateFile | null
  readonly script: MyScript | null
  readonly onKeep: () => void
}) => {
  const t = useT(TemplatesMessages)
  const text = useText()
  const fields = useMemo(() => inputFieldsOf(file?.inputs ?? []), [file])
  const { shown, code } = preview
  const [gave, setGave] = useState<FormAnswer | null>(null)
  const issues = Object.fromEntries(shown.issues.map((one) => [one.at ?? "", text(issueText(one))]))
  return (
    <section
      aria-label={t("editor.preview")}
      className="@container flex h-full min-h-0 min-w-0 flex-col bg-surface"
    >
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b border-subtle px-3 py-1">
        <Eye aria-hidden className="size-3.5 text-tertiary" />
        <h2 className="text-small font-medium text-primary">{t("editor.preview")}</h2>
        {preview.compiling ? (
          <span role="status" className="flex items-center gap-1.5 text-caption text-tertiary">
            <Spinner size={14} />
            {t("preview.compiling")}
          </span>
        ) : null}
        <span className="ml-auto flex min-w-0 items-center gap-1.5">
          <Select
            size="sm"
            aria-label={t("preview.sample")}
            className="max-w-44"
            value={preview.source}
            options={[
              ...preview.samples.map((name) => ({ value: name, label: name })),
              { value: NO_SAMPLE, label: t("preview.noSample") },
              ...(preview.hasRun ? [{ value: LAST_RUN, label: t("preview.lastRun") }] : []),
            ]}
            onChange={preview.pick}
          />
          <Button variant="ghost" size="sm" icon={Save} onClick={onKeep}>
            {t("preview.keep")}
          </Button>
        </span>
      </div>
      {preview.stale ? (
        <p className="flex shrink-0 items-center gap-1.5 border-b border-warning-line bg-warning-soft px-3 py-1.5 text-small text-warning">
          <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
          {t("preview.stale")}
        </p>
      ) : null}
      <div className="min-h-0 flex-1">
        {preview.text !== null ? (
          <GivenText text={preview.text} file={file} script={script} shown={shown} />
        ) : code !== null ? (
          <TemplateFrame
            code={code}
            title={title}
            inputs={shown.inputs}
            data={shown.data}
            fit="fill"
            onAnswer={(answer) => setGave(answer)}
          />
        ) : preview.failure !== null ? (
          <div className="p-4">
            <Banner tone="danger" icon={TriangleAlert}>
              <span className="font-medium">{t("preview.failed")}</span>
              <span className="block break-words">
                <TextView text={preview.failure} />
              </span>
            </Banner>
          </div>
        ) : preview.compiling ? (
          <div className="flex flex-col gap-4 p-5">
            <Skeleton className="h-7 w-1/2" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : (
          <EmptyState
            size="section"
            framed={false}
            icon={Eye}
            title={t("preview.nothing")}
            description={t("preview.nothingDescription")}
          />
        )}
      </div>
      <div className="flex max-h-[45%] shrink-0 flex-col gap-3 overflow-y-auto border-t border-subtle bg-raised px-4 py-3">
        {gave === null ? null : (
          <div role="status" className="flex flex-col gap-1">
            <p className="text-small font-medium text-primary">
              {t(gave._tag === "Success" ? "preview.gave" : "preview.gaveError")}
            </p>
            <pre className="max-h-48 overflow-auto rounded-lg bg-sunken p-2 font-mono text-mono-sm break-words whitespace-pre-wrap text-primary">
              {gave._tag === "Success"
                ? JSON.stringify(gave.outputs, null, 2)
                : formErrorText(gave.error)}
            </pre>
            {gave._tag !== "Success" || file === null ? null : (
              <IssueList
                issues={outputsOf(file.outputs ?? [], gave.outputs).issues.map((one) =>
                  text(issueText(one)),
                )}
              />
            )}
          </div>
        )}
        {script === null || file === null ? null : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <LaunchButton
                input={{
                  targets: [],
                  subject: { kind: "script", name: script.name },
                  prefill: { inputs: scriptInputs(file, script, shown.inputs) },
                  after: "stay",
                  onLaunched: preview.launched,
                }}
                label={TemplatesMessages.text("preview.run")}
              />
              <span className="text-small text-secondary">{t("preview.runHelp")}</span>
            </div>
            {preview.run === null ? null : (
              <DataRun key={preview.run} id={preview.run} onGiven={preview.ran} />
            )}
          </div>
        )}
        {fields.length === 0 ? (
          <p className="text-small text-tertiary">{t("preview.noInputs")}</p>
        ) : (
          <Disclosure title={t("preview.inputs")} defaultOpen>
            <SchemaFields
              fields={fields}
              values={preview.values}
              onChange={preview.type}
              issues={issues}
            />
          </Disclosure>
        )}
      </div>
    </section>
  )
}
