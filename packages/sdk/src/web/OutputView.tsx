import { lazy, type ReactNode, Suspense } from "react"
import {
  type DrawnOutput,
  type OutputSpec,
  readsAsTarget,
  textOf,
  type Value,
} from "../contracts/index.ts"
import { useT, useText } from "../i18n/react.tsx"
import { DataList, JsonTree, SkeletonText, Table } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { columnsOf, fieldTypeOf, isRecordList, itemTypeOf, textOutputOf } from "./output.ts"

// The heavy part of the components, loaded the first time an output shows text.
const Markdown = lazy(() =>
  import("../ui/content/index.ts").then((module) => ({ default: module.Markdown })),
)

const MarkdownText = ({ source }: { readonly source: string }) => (
  <Suspense fallback={<SkeletonText lines={2} />}>
    <Markdown source={source} variant="compact" />
  </Suspense>
)

export interface DrawnOutputViewProps {
  /** How the session drew its result (`DrawnOutput`). */
  readonly drawn: DrawnOutput
  readonly outputs: Readonly<Record<string, Value>>
  /** `content`: as tall as it needs (a page); `fill`: the box it is given (a panel). */
  readonly fit?: "content" | "fill" | undefined
}

/**
 * An output as it is declared: fields as a list of labels and values, a text as Markdown. A view
 * shows its fields, saying so: nothing draws a view on the web yet.
 */
export const OutputView = ({ drawn, outputs, fit = "content" }: DrawnOutputViewProps) => {
  const t = useT(SdkWebMessages)
  const box = fit === "fill" ? "h-full min-h-0 overflow-auto" : "min-w-0"
  const { form } = drawn
  if (form.form === "text") {
    const text = textOutputOf(outputs)
    return (
      <div className={box}>
        {text !== null && text.trim() !== "" ? (
          <MarkdownText source={text} />
        ) : (
          <p className="text-body text-tertiary">{t("output.none")}</p>
        )}
      </div>
    )
  }
  if (form.form === "view") {
    return (
      <div className={`flex flex-col gap-2 ${box}`}>
        <p className="text-caption text-secondary">{t("output.viewMissing")}</p>
        <OutputFields specs={drawn.specs} outputs={outputs} />
      </div>
    )
  }
  return (
    <div className={box}>
      <OutputFields specs={drawn.specs} outputs={outputs} />
    </div>
  )
}

/** Whether a value needs the width of the card: a text block, a list, a table, an object. */
const isBlock = (spec: OutputSpec, value: Value | undefined): boolean =>
  Array.isArray(value) ||
  (typeof value === "object" && value !== null && !readsAsTarget(value, spec.type)) ||
  spec.type === "markdown" ||
  spec.type === "text"

/** An output's fields, in the order of its specs: a label, and its value drawn by its type. */
export const OutputFields = ({
  specs,
  outputs,
}: {
  readonly specs: ReadonlyArray<OutputSpec>
  readonly outputs: Readonly<Record<string, Value>>
}) => {
  const t = useT(SdkWebMessages)
  if (specs.length === 0) return <p className="text-body text-tertiary">{t("output.none")}</p>
  const stacked = specs.some((spec) => isBlock(spec, outputs[spec.name]))
  return (
    <DataList
      layout={stacked ? "stacked" : "columns"}
      divided
      items={specs.map((spec) => ({
        id: spec.name,
        key: spec.label,
        value: <OutputValue spec={spec} value={outputs[spec.name]} />,
      }))}
    />
  )
}

/** One value of an output, drawn by its type. */
export const OutputValue = ({
  spec,
  value,
}: {
  readonly spec: OutputSpec
  readonly value: Value | undefined
}): ReactNode => {
  const show = useText()
  if (value === undefined || value === null || value === "") {
    return <span className="text-tertiary">—</span>
  }
  if (isRecordList(value, spec.type)) {
    const columns = columnsOf(value)
    const item = itemTypeOf(spec.type)
    return (
      <Table
        label={show(spec.label)}
        columns={columns.map((column) => ({ key: column, label: column }))}
        rows={value.map((row) =>
          Object.fromEntries(
            columns.map((column) => {
              const cell = row[column]
              return [
                column,
                cell === undefined || cell === null ? "" : textOf(cell, fieldTypeOf(item, column)),
              ]
            }),
          ),
        )}
      />
    )
  }
  if (Array.isArray(value)) {
    return (
      <ul className="list-disc pl-5">
        {value.map((item, index) => (
          <li key={index}>{textOf(item, itemTypeOf(spec.type))}</li>
        ))}
      </ul>
    )
  }
  if (readsAsTarget(value, spec.type)) return <span className="font-medium">{value.label}</span>
  if (typeof value === "object") return <JsonTree value={value} label={show(spec.label)} />
  if (typeof value === "string" && (spec.type === "markdown" || spec.type === "text")) {
    return <MarkdownText source={value} />
  }
  return <span className="break-words">{String(value)}</span>
}
