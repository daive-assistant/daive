import { ChevronRight } from "lucide-react"
import { useState } from "react"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"

/** A JSON value read structurally: objects and arrays fold, the rest shows in the code's colors. */
export const JsonTree = ({
  value,
  label,
  openTo = 2,
}: {
  readonly value: unknown
  /** The tree's accessible name. */
  readonly label: string
  /** Folded below this depth at first. */
  readonly openTo?: number
}) => (
  <div title={label} className="min-w-0 overflow-x-auto font-mono text-[12px] leading-5">
    <Node name={null} value={value} depth={0} openTo={openTo} last />
  </div>
)

const isContainer = (
  value: unknown,
): value is Readonly<Record<string, unknown>> | ReadonlyArray<unknown> =>
  typeof value === "object" && value !== null

const Scalar = ({ value }: { readonly value: unknown }) => {
  if (typeof value === "string") {
    return <span className="break-words text-code-string">{JSON.stringify(value)}</span>
  }
  if (typeof value === "number") return <span className="text-code-number">{String(value)}</span>
  if (typeof value === "boolean" || value === null) {
    return <span className="text-code-keyword">{String(value)}</span>
  }
  return <span className="text-tertiary">undefined</span>
}

const Node = ({
  name,
  value,
  depth,
  openTo,
  last,
}: {
  readonly name: string | null
  readonly value: unknown
  readonly depth: number
  readonly openTo: number
  readonly last: boolean
}) => {
  const t = useT(ComponentsMessages)
  const [open, setOpen] = useState(depth < openTo)
  const key =
    name === null ? null : (
      <>
        <span className="text-code-function">{name}</span>
        <span className="text-code-punctuation">: </span>
      </>
    )
  const comma = last ? null : <span className="text-code-punctuation">,</span>
  const indent = { paddingLeft: `${depth * 14}px` }
  if (!isContainer(value)) {
    return (
      <div style={indent}>
        <span className="ml-4">
          {key}
          <Scalar value={value} />
          {comma}
        </span>
      </div>
    )
  }
  const array = Array.isArray(value)
  const entries: ReadonlyArray<readonly [string, unknown]> = array
    ? (value as ReadonlyArray<unknown>).map((item, index) => [String(index), item] as const)
    : Object.entries(value)
  const [opening, closing] = array ? ["[", "]"] : ["{", "}"]
  const size = array
    ? t("jsonItems", { count: entries.length })
    : t("jsonKeys", { count: entries.length })
  if (entries.length === 0) {
    return (
      <div style={indent}>
        <span className="ml-4">
          {key}
          <span className="text-code-punctuation">
            {opening}
            {closing}
          </span>
          {comma}
        </span>
      </div>
    )
  }
  return (
    <div>
      <button
        type="button"
        style={indent}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={t("jsonToggle", { key: name ?? "JSON" })}
        className="group flex w-full items-center rounded-sm text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
      >
        <ChevronRight
          aria-hidden
          className={`size-3.5 shrink-0 text-tertiary transition-transform duration-fast ${open ? "rotate-90" : ""}`}
        />
        <span className="ml-0.5">
          {key}
          <span className="text-code-punctuation">{opening}</span>
          {open ? null : (
            <>
              <span className="mx-1 font-sans text-caption text-tertiary">{size}</span>
              <span className="text-code-punctuation">{closing}</span>
              {comma}
            </>
          )}
        </span>
      </button>
      {open ? (
        <>
          <div>
            {entries.map(([child, item], index) => (
              <Node
                key={child}
                name={array ? null : child}
                value={item}
                depth={depth + 1}
                openTo={openTo}
                last={index === entries.length - 1}
              />
            ))}
          </div>
          <div style={indent}>
            <span className="ml-4 text-code-punctuation">{closing}</span>
            {comma}
          </div>
        </>
      ) : null}
    </div>
  )
}
