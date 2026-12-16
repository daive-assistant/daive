import { CircleCheck, CircleX, Plug, TriangleExclamationPoint } from "lucide-react"
import { Fragment, type ReactNode } from "react"
import { RelativeTime } from "../data/RelativeTime.tsx"
import { cx } from "../internal/cx.ts"
import { useFormatters, useT } from "../internal/i18n.tsx"
import { type TextOrNode, useWords } from "../internal/text.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"
import { TONE_DOT_TEXT, TONE_LINE, TONE_SOFT_BG, TONE_TEXT } from "../primitives/tones.ts"
import { checkTone } from "./connection.ts"

/** The shape of CONTRACTS' `CheckResult`, declared here so that components need no contracts. */
export interface CheckResultLike {
  readonly ok: boolean
  /** "Connection succeeded", "Connection succeeded, read-only", "GitLab refuses this token". */
  readonly summary: TextOrNode
  readonly facts: ReadonlyArray<{
    readonly label: TextOrNode
    readonly value: string
    /** A date (ms since the epoch): shown as a localized day ("Mar 11, 2027") instead of `value`. */
    readonly at?: number | undefined
    readonly tone: "ok" | "warn" | "danger" | "neutral"
  }>
  readonly checkedAt: number
}

export interface ConnectionTestProps {
  readonly result: CheckResultLike | null
  readonly pending: boolean
  readonly onRun: () => void
  /** The form has unsaved changes: the button reads "Save and test" (the test runs on saved values). */
  readonly dirty?: boolean | undefined
  /** Another label for the button. */
  readonly runLabel?: ReactNode
  /** Why it cannot run now (a required field or secret missing). */
  readonly disabledReason?: ReactNode
  readonly className?: string | undefined
}

const ICONS = { success: CircleCheck, waiting: TriangleExclamationPoint, danger: CircleX } as const

/** A fact that is not fine: an icon and its word, never its color alone. */
const FACT_LOOKS = {
  warn: [TriangleExclamationPoint, "text-warning-dot", "factWarn"],
  danger: [CircleX, "text-danger-dot", "factDanger"],
} as const

/**
 * "Test connection" and what it found: the summary with its tone and when it ran,
 * then one line per fact. The previous result stays, dimmed, while a new test runs.
 */
export const ConnectionTest = ({
  result,
  pending,
  onRun,
  dirty = false,
  runLabel,
  disabledReason,
  className,
}: ConnectionTestProps) => {
  const t = useT(ComponentsMessages)
  const f = useFormatters()
  const words = useWords()
  const tone = result === null ? null : checkTone(result)
  const Icon = tone === null ? null : ICONS[tone]
  return (
    <div className={cx("flex min-w-0 flex-col gap-3", className)}>
      <div>
        <Button icon={Plug} pending={pending} disabledReason={disabledReason} onClick={onRun}>
          {runLabel ?? (dirty ? t("saveAndTest") : t("testConnection"))}
        </Button>
      </div>
      <div role="status" aria-busy={pending || undefined}>
        {result === null || tone === null || Icon === null ? null : (
          // v0's tone card: a soft fill and its line, the summary, then the facts in a grid.
          <div
            data-tone={tone}
            className={cx(
              "flex flex-col gap-3 rounded-xl border p-4",
              TONE_SOFT_BG[tone],
              TONE_LINE[tone],
              "transition-opacity duration-base",
              pending && "opacity-60",
            )}
          >
            <div className="flex items-start gap-2">
              <Icon aria-hidden className={cx("mt-0.5 size-4 shrink-0", TONE_DOT_TEXT[tone])} />
              <span className={cx("min-w-0 text-body font-medium", TONE_TEXT[tone])}>
                {words(result.summary)}
              </span>
              <span className="ml-auto shrink-0 text-small text-secondary">
                <RelativeTime at={result.checkedAt} />
              </span>
            </div>
            {result.facts.length === 0 ? null : (
              <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 pl-6 text-body">
                {result.facts.map((fact, index) => {
                  const look =
                    fact.tone === "warn" || fact.tone === "danger" ? FACT_LOOKS[fact.tone] : null
                  const FactIcon = look?.[0]
                  return (
                    <Fragment key={index}>
                      <dt className="text-secondary">{words(fact.label)}</dt>
                      <dd className="flex min-w-0 items-start gap-1.5 text-primary [overflow-wrap:anywhere]">
                        {look === null || FactIcon === undefined ? null : (
                          <>
                            <FactIcon
                              aria-hidden
                              className={cx("mt-0.5 size-3.5 shrink-0", look[1])}
                            />
                            <span className="sr-only">{t(look[2])}, </span>
                          </>
                        )}
                        {/* A day: its date and how far it is, "Mar 11, 2027 · in 3 months". */}
                        {fact.at === undefined
                          ? fact.value
                          : `${f.date(fact.at)} · ${f.distance(fact.at, Date.now())}`}
                      </dd>
                    </Fragment>
                  )
                })}
              </dl>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
