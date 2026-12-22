import { CircleCheck, CircleExclamationPoint, WandSparkles } from "lucide-react"
import { type ReactNode, useId } from "react"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"
import { CodeField, type CodeFieldProps } from "./CodeField.tsx"

/** What is wrong in a JSON text, and where. */
export interface JsonProblem {
  readonly line?: number | undefined
  /** The place in the JSON (`properties.age.minimum`), in mono. */
  readonly at?: string | undefined
  readonly words: ReactNode
}

export interface JsonFieldProps
  extends Pick<
    CodeFieldProps,
    | "id"
    | "aria-label"
    | "aria-labelledby"
    | "aria-describedby"
    | "value"
    | "onChange"
    | "invalid"
    | "minLines"
    | "filename"
  > {
  /** Each thing wrong with it, listed under it; the first one's line is marked. */
  readonly problems?: ReadonlyArray<JsonProblem> | undefined
  /** `false`: laying it out would lose something of it (a name written twice), so it is not offered. */
  readonly tidy?: boolean | undefined
  /** Said beside the button while nothing is wrong. */
  readonly fine?: ReactNode
}

/** `text` laid out, two spaces deep; `null` while it is not JSON, or when it already is. */
const laidOut = (text: string): string | null => {
  try {
    const next = JSON.stringify(JSON.parse(text), null, 2)
    return next === text ? null : next
  } catch {
    return null
  }
}

/** A text of JSON written by hand: its colors, « Beautify », and what is wrong with it by line. */
export const JsonField = ({
  problems = [],
  tidy = true,
  fine,
  invalid = false,
  "aria-describedby": describedBy,
  ...field
}: JsonFieldProps) => {
  const t = useT(ComponentsMessages)
  const id = useId()
  const pretty = tidy ? laidOut(field.value) : null
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <CodeField
        {...field}
        language="json"
        invalid={invalid || problems.length > 0}
        problemLine={problems[0]?.line}
        aria-describedby={[describedBy, `${id}-status`].filter(Boolean).join(" ")}
      />
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p id={`${id}-status`} role="status" className="flex items-center gap-1.5 text-small">
          {problems.length > 0 ? (
            <span className="flex items-center gap-1.5 text-danger">
              <CircleExclamationPoint aria-hidden className="size-3.5 shrink-0" />
              {t("issues", { n: problems.length })}
            </span>
          ) : fine === undefined ? null : (
            <span className="flex items-center gap-1.5 text-success">
              <CircleCheck aria-hidden className="size-3.5 shrink-0" />
              {fine}
            </span>
          )}
        </p>
        <Button
          variant="ghost"
          size="sm"
          icon={WandSparkles}
          disabled={pretty === null}
          onClick={() => {
            if (pretty !== null) field.onChange(pretty)
          }}
        >
          {t("beautify")}
        </Button>
      </div>
      {problems.length === 0 ? null : (
        <ul className="flex min-w-0 flex-col gap-1.5">
          {problems.map((problem, index) => (
            <li key={index} className="min-w-0 text-small text-secondary">
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                {problem.line === undefined ? null : (
                  <span className="text-tertiary tabular-nums">
                    {t("line", { line: problem.line })}
                  </span>
                )}
                {problem.at === undefined ? null : (
                  <code className="min-w-0 font-mono text-mono-sm break-words text-primary">
                    {problem.at}
                  </code>
                )}
                <span className="text-danger">{problem.words}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
