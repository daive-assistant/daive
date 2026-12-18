import {
  type Outcome,
  type Receipt,
  type ReceiptCommand,
  ReceiptsMessages,
  type Text,
} from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button, IconButton } from "@daive/sdk/ui"
import {
  ArrowUpRight,
  Check,
  CircleDashed,
  CircleHelp,
  CircleMinus,
  CircleStop,
  CircleX,
  Info,
  RotateCw,
  ShieldCheck,
  TriangleAlert,
  X,
} from "lucide-react"
import { type KeyboardEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react"
import {
  commandNotesOf,
  fileNoteOf,
  kindWord,
  RECEIPT_ROWS,
  ranTitleOf,
  rerunOf,
  type SignalLook,
  signalDetailOf,
  strongestKind,
} from "../../model/receiptModel.ts"
import { baseNameOf } from "../../model/sideModel.ts"
import { useFileSide } from "../session/SessionSides.tsx"
import { RerunContext } from "./useRerun.tsx"

/** The text color of a tone. */
export const toneClass = (tone: SignalLook["tone"]) => {
  switch (tone) {
    case "warning":
      return "text-warning"
    case "danger":
      return "text-danger"
    case "success":
      return "text-success"
    case "neutral":
      return "text-secondary"
  }
}

/** The icon of a flag: with its word, never the color alone. */
export const SignalIcon = ({ signal }: { readonly signal: SignalLook["signal"] }) => {
  const className = "size-3.5 shrink-0"
  switch (signal) {
    case "stale":
      return <TriangleAlert aria-hidden className={className} />
    case "failed":
      return <CircleX aria-hidden className={className} />
    case "fresh":
      return <ShieldCheck aria-hidden className={className} />
    case "unchecked":
      return <CircleDashed aria-hidden className={className} />
    case "unclear":
      return <CircleHelp aria-hidden className={className} />
  }
}

/** The icon of a command's outcome: never its color alone, its label says it too. */
const OutcomeIcon = ({ outcome }: { readonly outcome: Outcome }) => {
  const className = "size-3.5 shrink-0"
  switch (outcome) {
    case "passed":
      return <Check aria-hidden className={`${className} text-success`} />
    case "failed":
      return <X aria-hidden className={`${className} text-danger`} />
    case "unclear":
      return (
        <span aria-hidden className={`${className} text-center font-medium text-tertiary`}>
          ?
        </span>
      )
    case "notRun":
      return <CircleMinus aria-hidden className={`${className} text-tertiary`} />
    case "cut":
      return <CircleStop aria-hidden className={`${className} text-tertiary`} />
  }
}

/**
 * A row of the panel: a button that shows its call in the conversation. A file's row (`file`)
 * also opens it beside the conversation: by `o`, or by its `↗`.
 */
const Row = ({
  seq,
  label,
  onShow,
  file,
  children,
}: {
  readonly seq: number
  readonly onShow: (seq: number) => void
  readonly label: string
  readonly file?: string
  readonly children: ReactNode
}) => {
  const t = useT(ReceiptsMessages)
  const text = useText()
  const side = useFileSide()
  return (
    <li className="flex min-w-0 items-center gap-1">
      <button
        type="button"
        data-receipt-row=""
        data-receipt-file={file}
        aria-label={label}
        title={t("showCall")}
        onClick={() => onShow(seq)}
        className="flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-0.5 text-left text-small transition-colors hover:bg-hover/60 focus-visible:outline-2 focus-visible:outline-focus"
      >
        {children}
      </button>
      {file === undefined || side === null ? null : (
        <IconButton
          icon={ArrowUpRight}
          size="sm"
          variant="ghost"
          data-testid="receipt-open-file"
          label={
            side.side.openFileLabel === undefined
              ? baseNameOf(file)
              : `${text(side.side.openFileLabel)} · ${baseNameOf(file)}`
          }
          shortcut="o"
          onClick={() => side.open({ path: file })}
        />
      )}
    </li>
  )
}

/** A section: its title, its first rows, and `+N more` to show the rest. */
const Section = <A,>({
  title,
  rows,
  more,
  render,
}: {
  readonly title: string
  readonly rows: ReadonlyArray<A>
  /** Beyond what the receipt lists. */
  readonly more: number
  readonly render: (row: A) => ReactNode
}) => {
  const t = useT(ReceiptsMessages)
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, RECEIPT_ROWS)
  const hidden = rows.length - shown.length
  return (
    <section className="flex flex-col gap-0.5">
      <h4 className="px-1.5 text-small font-medium text-secondary">{title}</h4>
      <ul className="flex flex-col">{shown.map(render)}</ul>
      {hidden === 0 ? null : (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="self-start rounded-md px-1.5 py-0.5 text-small text-link hover:underline focus-visible:outline-2 focus-visible:outline-focus"
        >
          {t("more", { count: hidden })}
        </button>
      )}
      {more === 0 ? null : (
        <p className="px-1.5 text-small text-tertiary">{t("more", { count: more })}</p>
      )}
    </section>
  )
}

const CommandRow = ({
  command,
  onShow,
}: {
  readonly command: ReceiptCommand
  readonly onShow: (seq: number) => void
}) => {
  const f = useFormatters()
  const text = useText()
  const t = useT(ReceiptsMessages)
  const kind = strongestKind(command.checks)
  const notes = commandNotesOf(command).map(text)
  const outcome =
    command.outcome === "passed"
      ? t("passedWord")
      : command.outcome === "failed"
        ? t("failedWord")
        : null
  return (
    <Row
      seq={command.seq}
      onShow={onShow}
      label={[command.command, outcome, ...notes].filter((part) => part !== null).join(" · ")}
    >
      <OutcomeIcon outcome={command.outcome} />
      {/* Claude's text: plain, never Markdown nor a link. */}
      <code className="min-w-0 flex-1 truncate font-mono text-primary" title={command.command}>
        {command.command}
      </code>
      {kind === null ? null : (
        <span className="shrink-0 text-tertiary">{text(kindWord(kind))}</span>
      )}
      {command.at === null ? null : (
        <span className="shrink-0 text-tertiary tabular-nums">{f.time(command.at)}</span>
      )}
      {notes.length === 0 ? null : (
        <span className="shrink-0 text-tertiary">{notes.join(" · ")}</span>
      )}
    </Row>
  )
}

/**
 * The check the flag speaks of, to run again: the command whole (Claude's text, plain, wrapped
 * where it is long), and a button that starts it in my shell, in the session's folder. Claude gets
 * the output.
 */
const RerunBar = () => {
  const t = useT(ReceiptsMessages)
  const rerun = useContext(RerunContext)
  const text = useText()
  if (rerun === null) return null
  return (
    <div className="flex flex-col gap-1.5 pl-5">
      <code className="font-mono text-small break-all whitespace-pre-wrap text-primary">
        <bdi>{rerun.command}</bdi>
      </code>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          icon={RotateCw}
          aria-label={t("rerun", { command: rerun.command })}
          shortcut="Shift+R"
          showShortcut
          disabledReason={rerun.why === null ? undefined : text(rerun.why)}
          onClick={() => void rerun.run()}
        >
          {t("rerunShort")}
        </Button>
        <span className="text-small text-tertiary">{t("rerunHint")}</span>
      </div>
    </div>
  )
}

/**
 * What a turn did, unfolded: its flag and why, the files it edited, the commands it ran and how
 * they ended, and what Daive cannot see. `↑` and `↓` go through its rows, `Enter` shows a row's
 * call in the conversation, `o` opens a file's row beside it.
 */
export const ReceiptPanel = ({
  receipt,
  look,
  tinted,
  onShow,
  focus,
}: {
  readonly receipt: Receipt
  readonly look: SignalLook | null
  /** The last turn's: its flag in color. */
  readonly tinted: boolean
  readonly onShow: (seq: number) => void
  /** Opened just now, by me: its first row takes the focus. */
  readonly focus: boolean
}) => {
  const t = useT(ReceiptsMessages)
  const text = useText()
  const f = useFormatters()
  const box = useRef<HTMLElement>(null)
  const detail = signalDetailOf(receipt)
  // Once, as it opens: a panel left open does not take the focus when the page comes back.
  const focusing = useRef(focus)
  useEffect(() => {
    if (!focusing.current) return
    box.current?.querySelector<HTMLElement>("[data-receipt-row]")?.focus({ preventScroll: true })
  }, [])
  const side = useFileSide()
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "o" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const file = (document.activeElement as HTMLElement | null)?.dataset.receiptFile
      if (file === undefined || side === null) return
      // Not also the page's `o`.
      event.preventDefault()
      event.stopPropagation()
      side.open({ path: file })
      return
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return
    const rows = [...(box.current?.querySelectorAll<HTMLElement>("[data-receipt-row]") ?? [])]
    const at = rows.indexOf(document.activeElement as HTMLElement)
    const next =
      rows[event.key === "ArrowDown" ? Math.min(rows.length - 1, at + 1) : Math.max(0, at - 1)]
    if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    next.focus()
  }
  const files = receipt.files.length + receipt.filesMore
  const commands = receipt.commands.length + receipt.commandsMore
  const label = (value: Text) => text(value)
  return (
    <section
      ref={box}
      aria-label={t("whatHappened")}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-2 rounded-lg border border-default bg-raised px-2 py-2"
    >
      <h3 className="px-1.5 text-small font-medium text-primary">{t("whatHappened")}</h3>
      {look === null ? null : (
        <div className="flex flex-col gap-0.5 px-1.5">
          <p
            className={`flex items-center gap-1.5 text-small font-medium ${tinted ? toneClass(look.tone) : "text-secondary"}`}
          >
            <SignalIcon signal={look.signal} />
            {label(look.label)}
          </p>
          {detail === null ? null : (
            <p className="pl-5 text-small break-words text-secondary">{label(detail)}</p>
          )}
          {tinted && rerunOf(receipt) !== null ? <RerunBar /> : null}
        </div>
      )}
      {files === 0 ? null : (
        <Section
          title={t("edited", { count: files })}
          rows={receipt.files}
          more={receipt.filesMore}
          render={(file) => {
            const note = fileNoteOf(file)
            return (
              <Row
                key={file.path}
                seq={file.seq}
                onShow={onShow}
                file={file.path}
                label={[
                  file.path,
                  t("edits", { count: file.edits }),
                  ...(note === null ? [] : [text(note)]),
                ].join(" · ")}
              >
                <code className="min-w-0 flex-1 truncate font-mono text-primary" title={file.path}>
                  <bdi>{file.path}</bdi>
                </code>
                <span className="shrink-0 text-tertiary tabular-nums">
                  {t("edits", { count: file.edits })}
                </span>
                {file.at === null ? null : (
                  <span className="shrink-0 text-tertiary tabular-nums">{f.time(file.at)}</span>
                )}
                {note === null ? null : (
                  <span className="shrink-0 text-tertiary">{text(note)}</span>
                )}
              </Row>
            )
          }}
        />
      )}
      {commands === 0 ? null : (
        <Section
          title={text(ranTitleOf(receipt))}
          rows={receipt.commands}
          more={receipt.commandsMore}
          render={(command) => <CommandRow key={command.seq} command={command} onShow={onShow} />}
        />
      )}
      <p className="flex items-start gap-1.5 px-1.5 text-small text-tertiary">
        <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {t("notSeen")}
      </p>
    </section>
  )
}
