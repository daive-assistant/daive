import {
  type FieldType,
  isLabelledRef,
  isListType,
  isRecordType,
  type LabelledRef,
  literal,
  type Value,
} from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Chip } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { hrefOf, OutputValue } from "@daive/sdk/web"
import { Check, ExternalLink, Minus } from "lucide-react"
import type { ReactNode } from "react"
import { StoresMessages } from "../../messages.ts"
import { lineOf } from "../../shared/items.ts"
import { choiceTint } from "../model/look.ts"
import { itemRoute } from "../routes.ts"
import { useCalled, useFound } from "./related.tsx"

/** How many values of a list one line shows. */
const SHOWN = 3

const OURS = "stores."

/** A target or an item: as it is called now, or as it was when I picked it, with its page. */
const TargetValue = ({ target }: { readonly target: LabelledRef }) => {
  const found = useFound()(target)?.target
  const label = found?.label ?? target.label
  const route =
    found?.href ??
    (target.kind.startsWith(OURS) ? itemRoute(target.kind.slice(OURS.length), target.id) : null)
  return (
    <Chip
      title={label}
      // Above the link of the row it is in.
      className="relative z-10"
      {...(route === null ? {} : { href: hrefOf(route) })}
    >
      <span className="truncate">{label}</span>
    </Chip>
  )
}

/** `https://lumen.example/a` → `lumen.example/a`. */
const shortUrl = (url: string): string =>
  url.replace(/^https?:\/\/(?:www\.)?/, "").replace(/\/$/, "")

/** A day is that day wherever I am: read as a local one, never as midnight in London. */
const dayOf = (value: string): number => Date.parse(`${value}T00:00:00`)

const One = ({ type, value }: { readonly type: FieldType; readonly value: Value }): ReactNode => {
  const t = useT(StoresMessages)
  const { number, date, dateTime } = useFormatters()
  const called = useCalled()
  // An object says what it is before its fields do: one of three texts may look like a target.
  if (isRecordType(type)) return <span className="truncate">{called(type, value)}</span>
  if (isLabelledRef(value)) return <TargetValue target={value} />
  if (typeof type === "object" && "choice" in type) {
    const text = String(value)
    return <Chip tint={choiceTint(type.choice, text)}>{text}</Chip>
  }
  if (typeof value === "boolean") {
    const Icon = value ? Check : Minus
    return (
      <span className="inline-flex items-center gap-1">
        <Icon aria-hidden className={`size-3.5 ${value ? "text-success-dot" : "text-tertiary"}`} />
        {t(value ? "value.yes" : "value.no")}
      </span>
    )
  }
  if (typeof value === "number") return <span className="tabular-nums">{number(value)}</span>
  if (type === "date" && !Number.isNaN(dayOf(String(value)))) {
    return (
      <time dateTime={String(value)} className="whitespace-nowrap">
        {date(dayOf(String(value)))}
      </time>
    )
  }
  if (type === "datetime" && !Number.isNaN(Date.parse(String(value)))) {
    return (
      <time dateTime={String(value)} className="whitespace-nowrap">
        {dateTime(Date.parse(String(value)))}
      </time>
    )
  }
  if (type === "url" && /^https?:\/\//.test(String(value))) {
    return (
      <a
        href={String(value)}
        target="_blank"
        rel="noreferrer"
        className="relative z-10 inline-flex max-w-full items-center gap-1 text-primary underline decoration-subtle underline-offset-2 hover:decoration-current"
      >
        <span className="truncate">{shortUrl(String(value))}</span>
        <ExternalLink aria-hidden className="size-3 shrink-0 text-tertiary" />
      </a>
    )
  }
  if (type === "branch" || type === "path") {
    return <code className="break-all font-mono text-mono-sm">{String(value)}</code>
  }
  return <span className="truncate">{lineOf(value, type)}</span>
}

const isNothing = (value: Value | undefined): value is null | undefined =>
  value === undefined || value === null

/** A value on one line: a cell of the list, a line of a card. Nothing for what holds nothing. */
export const ValueLine = ({
  type,
  value,
  wrap = false,
}: {
  readonly type: FieldType
  readonly value: Value | undefined
  /** The values of a list go to a next line where one is too short. */
  readonly wrap?: boolean
}): ReactNode => {
  if (isNothing(value)) return null
  if (!isListType(type) || !Array.isArray(value)) return <One type={type} value={value} />
  const all = value as ReadonlyArray<Value>
  return (
    <span
      className={`flex min-w-0 items-center gap-1 ${wrap ? "flex-wrap" : ""}`}
      title={lineOf(value, type)}
    >
      {all.slice(0, SHOWN).map((one, at) => (
        <Tag key={at} type={type.list} value={one} />
      ))}
      {all.length > SHOWN ? (
        <span className="text-caption text-tertiary">+{all.length - SHOWN}</span>
      ) : null}
    </span>
  )
}

/** A value of a list: always a chip, so that where one ends is seen. */
const Tag = ({ type, value }: { readonly type: FieldType; readonly value: Value }) => {
  const called = useCalled()
  return typeof type === "object" && ("target" in type || "choice" in type) ? (
    <One type={type} value={value} />
  ) : (
    <Chip>{called(type, value)}</Chip>
  )
}

/** Whether a value takes a block of its own on the page of an item. */
export const isBlock = (type: FieldType): boolean => {
  const one = isListType(type) ? type.list : type
  return one === "markdown" || one === "text" || one === "file" || isRecordType(one)
}

/** A value, whole: what the page of an item shows. */
export const ValueWhole = ({
  type,
  value,
}: {
  readonly type: FieldType
  readonly value: Value | undefined
}): ReactNode => {
  if (isNothing(value)) return <span className="text-tertiary">—</span>
  if (type === "markdown") return <Markdown source={String(value)} />
  if (type === "text") {
    return <p className="whitespace-pre-wrap break-words text-body">{String(value)}</p>
  }
  if (isBlock(type)) {
    return (
      <OutputValue
        spec={{
          name: "value",
          type,
          label: literal(""),
          description: "",
          required: false,
          trust: "team",
        }}
        value={value}
      />
    )
  }
  if (isListType(type) && Array.isArray(value)) {
    return (
      <span className="flex flex-wrap gap-1">
        {(value as ReadonlyArray<Value>).map((one, at) => (
          <Tag key={at} type={type.list} value={one} />
        ))}
      </span>
    )
  }
  return (
    <span className="break-words [&_.truncate]:whitespace-normal">
      <One type={type} value={value} />
    </span>
  )
}
