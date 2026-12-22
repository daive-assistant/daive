import { useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { History, Square } from "lucide-react"
import { type ReactNode, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import type { Recap } from "../model/bench.ts"
import { useStepTitle } from "./canvasNodes.ts"

/**
 * The foot of the canvas, in the room it leaves (`FlowCanvas`'s `foot`): what the next try of the draft does, and its button; the try that
 * runs, and Stop; on an empty canvas, how to begin.
 */
export const TryBar = ({
  empty,
  onPickRun,
  recap,
  forgotten,
  estimate,
  trying,
  onStop,
  asks,
  run,
}: {
  readonly empty: boolean
  readonly onPickRun: () => void
  /** What the next try runs again and what it keeps; `null` while one runs. */
  readonly recap: Recap | null
  /** The last try's run is gone: nothing is kept. */
  readonly forgotten: boolean
  /** What a whole try should cost, in dollars; `null` when too few runs tell it. */
  readonly estimate: number | null
  /** The run of the try at work, if any. */
  readonly trying: string | null
  readonly onStop: () => Promise<boolean>
  /** What the try at work asks of me, over the bar. */
  readonly asks: ReactNode
  /** « Run all ». */
  readonly run: ReactNode
}) => {
  const t = useT(WorkflowsMessages)
  const titleIn = useStepTitle()
  const [stopping, setStopping] = useState(false)
  if (empty) {
    return (
      <div className="flex justify-center pb-6">
        <div className="pointer-events-auto flex max-w-md flex-col items-center gap-3 rounded-xl border border-default bg-raised px-6 py-5 text-center shadow-lg">
          <div className="flex flex-col gap-1">
            <p className="text-heading text-primary">{t("editor.empty")}</p>
            <p className="text-small text-balance text-secondary">{t("editor.emptyHelp")}</p>
          </div>
          <Button variant="secondary" size="sm" icon={History} onClick={onPickRun}>
            {t("page.newFromRun")}
          </Button>
        </div>
      </div>
    )
  }
  const lines: ReadonlyArray<string> =
    trying !== null || recap === null
      ? []
      : [
          ...(forgotten ? [t("bench.forgotten")] : []),
          ...(recap.changed === null
            ? []
            : [
                t("bench.changing", {
                  step: titleIn(recap.changed),
                  count: recap.after,
                }),
              ]),
          ...(recap.kept === null
            ? []
            : [
                `${t("bench.kept", { step: titleIn(recap.kept) })}${
                  recap.filesStay ? ` ${t("bench.filesStay")}` : ""
                }`,
              ]),
        ]
  return (
    <div className="flex min-w-0 flex-col items-center gap-2">
      {asks}
      <section
        aria-label={t("editor.try")}
        className="pointer-events-auto flex max-w-full min-w-0 items-center rounded-xl border border-default bg-raised p-2 shadow-lg @[22rem]:gap-4 @[22rem]:pl-3.5"
      >
        {/* The buttons keep their room: with too little of it, the words are only read aloud. */}
        <div
          className="sr-only min-w-0 flex-col text-small text-secondary @[22rem]:not-sr-only @[22rem]:flex"
          aria-live="polite"
        >
          {trying !== null ? (
            <a href={hrefOf(`/runs/${trying}`)} className="text-link hover:underline">
              {t("bench.trying")}
            </a>
          ) : lines.length === 0 ? (
            <span className="truncate">{t("editor.tryBar")}</span>
          ) : (
            lines.map((line) => (
              <span key={line} className="truncate" title={line}>
                {line}
              </span>
            ))
          )}
          {estimate === null || trying !== null ? null : (
            <span className="tabular-nums">{t("bench.estimate", { amount: estimate })}</span>
          )}
        </div>
        {trying !== null ? (
          <Button
            variant="secondary"
            icon={Square}
            pending={stopping}
            onClick={async () => {
              setStopping(true)
              await onStop()
              setStopping(false)
            }}
          >
            {t("run.stop")}
          </Button>
        ) : (
          <div className="flex max-w-72 min-w-0 shrink-0">{run}</div>
        )}
      </section>
    </div>
  )
}
