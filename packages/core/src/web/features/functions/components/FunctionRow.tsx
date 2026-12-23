import {
  type FieldType,
  type InputSpec,
  isRequired,
  type OperationInfo,
  textOf,
} from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Badge, CopyChip, KindIcon } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { TypeOutline, targetKindAtom, useTypeWords } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { ChevronRight, Eye, PenLine } from "lucide-react"
import { type ReactNode, useId } from "react"
import { FunctionsWebMessages } from "../messages.ts"

/** Whether the words of a type leave out what it holds: its fields, its values. */
const holdsMore = (type: FieldType): boolean =>
  typeof type === "object" && !("target" in type) && !("list" in type && !holdsMore(type.list))

/** One input or output: its name, its type, and what it is. */
const Value = ({
  name,
  type,
  notes,
  children,
}: {
  readonly name: string
  readonly type: FieldType
  readonly notes: ReadonlyArray<string>
  readonly children: ReactNode
}) => {
  const words = useTypeWords()
  return (
    <li className="flex min-w-0 flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <code className="min-w-0 font-mono text-mono-sm font-medium break-all text-primary">
          {name}
        </code>
        <span className="text-small text-tertiary">{[words(type), ...notes].join(", ")}</span>
      </div>
      {children}
      {holdsMore(type) ? (
        <div className="border-l border-subtle pl-3">
          <TypeOutline type={type} />
        </div>
      ) : null}
    </li>
  )
}

const Part = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-2">
    <h4 className="text-small font-medium text-secondary">{title}</h4>
    {children}
  </section>
)

const VALUES = "flex min-w-0 flex-col divide-y divide-subtle"

/** What a function says of itself: what it does, on what, what it takes and gives. */
const Details = ({ fn }: { readonly fn: OperationInfo }) => {
  const t = useT(FunctionsWebMessages)
  const show = useText()
  const kind = useAtomValue(targetKindAtom(fn.kind))
  const notesOf = (input: InputSpec) => {
    const value = input.default === undefined ? "" : textOf(input.default, input.type)
    if (value !== "") return [t("byDefault", { value })]
    return isRequired(input) && input.default === undefined ? [] : [t("optional")]
  }
  return (
    <div className="flex min-w-0 flex-col gap-5 pt-1 pr-4 pb-5 pl-15">
      <Markdown variant="compact" source={fn.description} />
      {fn.confirm ? <p className="text-small text-secondary">{t("asks")}</p> : null}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <CopyChip value={fn.id} label={t("copyName")} />
        <span className="text-small text-primary">
          {fn.targetless === true
            ? t("noTarget")
            : t("worksOn", { kind: kind === null ? fn.kind : show(kind.label) })}
        </span>
      </div>
      <div className="grid min-w-0 gap-x-8 gap-y-5 @[640px]/functions:grid-cols-2">
        <Part title={t("inputs")}>
          {fn.inputs.length === 0 ? (
            <p className="text-small text-tertiary">{t("noInputs")}</p>
          ) : (
            <ul className={VALUES}>
              {fn.inputs.map((input) => (
                <Value key={input.name} name={input.name} type={input.type} notes={notesOf(input)}>
                  <span className="text-small text-secondary">
                    {show(input.label)}
                    {input.help === undefined ? null : <>. {show(input.help)}</>}
                  </span>
                </Value>
              ))}
            </ul>
          )}
        </Part>
        <Part title={t("outputs")}>
          {fn.outputs.length === 0 ? (
            <p className="text-small text-tertiary">{t("noOutputs")}</p>
          ) : (
            <ul className={VALUES}>
              {fn.outputs.map((output) => (
                <Value
                  key={output.name}
                  name={output.name}
                  type={output.type}
                  notes={isRequired(output) ? [] : [t("maybeNone")]}
                >
                  <Markdown
                    variant="compact"
                    source={output.description}
                    className="text-small text-secondary"
                  />
                </Value>
              ))}
            </ul>
          )}
        </Part>
      </div>
    </div>
  )
}

/** One function of the list: what it is at a glance, which unfolds what it takes and gives. */
export const FunctionRow = ({
  fn,
  open,
  onToggle,
}: {
  readonly fn: OperationInfo
  readonly open: boolean
  readonly onToggle: () => void
}) => {
  const t = useT(FunctionsWebMessages)
  const show = useText()
  const id = useId()
  const writes = fn.effect === "write"
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={onToggle}
        className="group/function flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left transition-colors duration-fast hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        <KindIcon
          icon={writes ? PenLine : Eye}
          tint={writes ? "amber" : "sky"}
          size={32}
          label={t(writes ? "write" : "read")}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-primary">{show(fn.label)}</span>
            <code className="min-w-0 truncate font-mono text-mono-sm text-tertiary">{fn.id}</code>
            {writes ? (
              <span aria-hidden>
                <Badge tone="waiting">{t("write")}</Badge>
              </span>
            ) : null}
          </span>
          {open ? null : (
            <span className="line-clamp-1 text-small text-secondary">
              {fn.description.replaceAll("`", "")}
            </span>
          )}
        </span>
        <ChevronRight
          aria-hidden
          className="mt-2 size-4 shrink-0 text-tertiary transition-transform duration-base ease-out group-aria-expanded/function:rotate-90"
        />
      </button>
      {open ? (
        <div id={id}>
          <Details fn={fn} />
        </div>
      ) : null}
    </li>
  )
}
