import { ReceiptsMessages, type Run } from "@daive/sdk/contracts"
import { TextView, useText } from "@daive/sdk/i18n/react"
import { Tooltip } from "@daive/sdk/ui"
import { SignalIcon, toneClass } from "../../sessions/index.ts"
import { type SeenLook, seenOf } from "../model/seenModel.ts"

/**
 * The facts of what Daive saw: how many commands its sessions ran, how many files changed in its
 * folder since it began. Nothing when there are none.
 */
const SeenFacts = ({ seen }: { readonly seen: SeenLook }) => {
  const text = useText()
  const files = seen.files
  if (seen.ran === null && files === null) return null
  return (
    <>
      {seen.ran === null ? null : (
        <p className="text-small text-secondary">
          <TextView text={seen.ran} />
        </p>
      )}
      {files === null ? null : (
        <Tooltip
          content={
            files.hints.length === 0 ? undefined : files.hints.map((hint) => text(hint)).join(" ")
          }
        >
          <p
            className="flex flex-wrap items-center gap-x-2 text-small text-secondary"
            {...(files.hints.length === 0 ? {} : { tabIndex: 0 })}
          >
            <TextView text={files.text} />
            {files.lines === null ? null : (
              <span className="font-mono text-mono-sm tabular-nums">
                <TextView text={files.lines} />
              </span>
            )}
          </p>
        </Tooltip>
      )}
    </>
  )
}

/**
 * What Daive saw of a run as the last line of « Checked by Daive », which takes the place of its
 * card when the action has checks: its facts only, the checks saying the rest.
 */
export const SeenLine = ({ run }: { readonly run: Run }) => {
  const seen = seenOf(run)
  if (seen === null || (seen.ran === null && seen.files === null)) return null
  return (
    <div data-testid="run-seen-facts" className="flex flex-col gap-1 border-t border-subtle pt-2">
      <SeenFacts seen={seen} />
    </div>
  )
}

/**
 * "Seen by Daive": what its sessions did as Daive saw it (`Run.receipt`), beside what Claude
 * declared, and what git counts in its folder since it began (`Run.changed`). Nothing when it has
 * no receipt: a run without a session has none, its steps have theirs.
 */
export const SeenCard = ({ run }: { readonly run: Run }) => {
  const text = useText()
  const seen = seenOf(run)
  if (seen === null) return null
  return (
    <section
      data-testid="run-seen"
      aria-label={text(ReceiptsMessages.text("seenTitle"))}
      className="flex min-w-0 flex-col gap-1.5 rounded-xl border border-default bg-raised px-4 py-3 shadow-xs"
    >
      <h3 className="text-caption font-medium text-tertiary">
        <TextView text={ReceiptsMessages.text("seenTitle")} />
      </h3>
      {seen.flag === null ? null : (
        <p
          data-signal={seen.flag.signal}
          className={`flex items-center gap-1.5 text-body font-medium ${toneClass(seen.flag.tone)}`}
        >
          <SignalIcon signal={seen.flag.signal} />
          <TextView text={seen.flag.label} />
        </p>
      )}
      {seen.detail === null ? null : (
        <p className="text-small break-words text-secondary">
          <TextView text={seen.detail} />
        </p>
      )}
      <SeenFacts seen={seen} />
    </section>
  )
}
