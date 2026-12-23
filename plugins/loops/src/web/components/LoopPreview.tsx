import type { PlannedInput, TryOutput } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button, Elapsed, InlineNotice, ScrollArea, serverNow } from "@daive/sdk/ui"
import {
  type ActionPreviewProps,
  loadableOf,
  sessionAtom,
  tryCommandAtom,
  tryKeyOf,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import type { AsyncResult } from "effect/reactivity"
import { Play, Square } from "lucide-react"
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { LoopsMessages } from "../../messages.ts"
import { LOOP_LIMITS } from "../../shared/limits.ts"
import { parseUntil, untilFromClick, untilText } from "../../shared/until.ts"
import {
  numberContext,
  TRY_SLOW_MS,
  type TryLine,
  type TryVerdict,
  tryLinesOf,
  verdictOf,
} from "../model/tryOutput.ts"

/** The text of an input of the launch being drafted, trimmed; `""` when it has none. */
const textOf = (inputs: ReadonlyArray<PlannedInput>, name: string): string => {
  const value = inputs.find((input) => input.name === name)?.value
  return typeof value === "string" ? value.trim() : ""
}

/** Where "Try it" runs the check: the folder the loop would work in, its copy's workspace before it exists. */
interface Place {
  readonly workspace: string
  readonly path: string
  /** It works in the workspace's own folder or a worktree already there, not a copy to come. */
  readonly shared: boolean
}

const placeOf = (plan: ActionPreviewProps["plan"]): Place | null => {
  const placement = plan.placement
  if (placement === null || placement.workspace === null) return null
  const tag = placement.checkout._tag
  const shared = tag === "Main" || tag === "Existing"
  return { workspace: placement.workspace, path: shared ? placement.path : ".", shared }
}

/** One try: what it ran, the key of its stream, when I started it. */
interface Tried {
  readonly key: string
  readonly command: string
  readonly startedAt: number
}

/** What the last try said: its output as far as it went, or why it could not run. */
type Said =
  | { readonly _tag: "Output"; readonly output: TryOutput; readonly stopped: boolean }
  | { readonly _tag: "Failed"; readonly error: ReactNode }

/**
 * Reads the stream of one try while mounted: the command runs as long as it is read, and stops
 * when it unmounts (Stop, a new try, the dialog or the form closed). A step of the form left keeps
 * it mounted.
 */
const TryReader = ({
  tryKey,
  onResult,
}: {
  readonly tryKey: string
  readonly onResult: (result: AsyncResult.AsyncResult<TryOutput, unknown>) => void
}) => {
  const result = useAtomValue(tryCommandAtom(tryKey))
  const told = useRef(onResult)
  told.current = onResult
  useEffect(() => told.current(result), [result])
  return null
}

/** A number of the output: a real button, one tab stop for them all, then the arrows. */
interface NumberAt {
  readonly id: string
  readonly line: TryLine
  readonly at: number
  readonly text: string
}

/** `14` of `14 failed`: a button that makes it the goal. */
const NumberButton = ({
  number,
  current,
  onChoose,
  register,
}: {
  readonly number: NumberAt
  readonly current: boolean
  readonly onChoose: (number: NumberAt) => void
  readonly register: (id: string, node: HTMLButtonElement | null) => void
}) => {
  const t = useT(LoopsMessages)
  return (
    <button
      type="button"
      ref={(node) => register(number.id, node)}
      data-number={number.id}
      tabIndex={current ? 0 : -1}
      aria-label={t("try.number", {
        text: number.text,
        context: numberContext(number.line.text, number.at, number.text),
      })}
      onClick={() => onChoose(number)}
      className="rounded-sm text-accent underline decoration-dotted underline-offset-2 hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-focus"
    >
      {number.text}
    </button>
  )
}

/** The lines of a try, each number a button; the last ones, the latest at the bottom. */
const TryLines = ({
  lines,
  following,
  onChoose,
}: {
  readonly lines: ReadonlyArray<TryLine>
  readonly following: boolean
  readonly onChoose: (number: NumberAt) => void
}) => {
  const t = useT(LoopsMessages)
  const numbers = useMemo(
    () =>
      lines.flatMap((line) =>
        line.numbers.map(
          (one): NumberAt => ({
            id: `${line.source}:${line.index}:${one.at}`,
            line,
            at: one.at,
            text: one.text,
          }),
        ),
      ),
    [lines],
  )
  const nodes = useRef(new Map<string, HTMLButtonElement>())
  const register = (id: string, node: HTMLButtonElement | null) => {
    if (node === null) nodes.current.delete(id)
    else nodes.current.set(id, node)
  }
  const [focused, setFocused] = useState<string | null>(null)
  const current = numbers.some((one) => one.id === focused) ? focused : (numbers[0]?.id ?? null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (following && lines.length > 0) end.current?.scrollIntoView({ block: "nearest" })
  }, [following, lines])

  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const from = numbers.findIndex((one) => one.id === current)
    if (from < 0) return
    const here = numbers[from] as NumberAt
    const lineOf = (one: NumberAt) => `${one.line.source}:${one.line.index}`
    let to: number | null = null
    if (event.key === "ArrowRight") to = Math.min(numbers.length - 1, from + 1)
    else if (event.key === "ArrowLeft") to = Math.max(0, from - 1)
    else if (event.key === "Home") to = 0
    else if (event.key === "End") to = numbers.length - 1
    else if (event.key === "ArrowDown") {
      const next = numbers.findIndex((one, n) => n > from && lineOf(one) !== lineOf(here))
      to = next < 0 ? from : next
    } else if (event.key === "ArrowUp") {
      const before = numbers
        .slice(0, from)
        .filter((one) => lineOf(one) !== lineOf(here))
        .at(-1)
      to = before === undefined ? from : numbers.indexOf(before)
    }
    if (to === null) return
    event.preventDefault()
    const target = numbers[to] as NumberAt
    setFocused(target.id)
    nodes.current.get(target.id)?.focus()
  }

  const segments = (line: TryLine): ReactNode => {
    if (line.numbers.length === 0) return line.text === "" ? "\u00a0" : line.text
    const parts: Array<ReactNode> = []
    let from = 0
    for (const one of line.numbers) {
      if (one.at > from) parts.push(line.text.slice(from, one.at))
      const id = `${line.source}:${line.index}:${one.at}`
      parts.push(
        <NumberButton
          key={id}
          number={{ id, line, at: one.at, text: one.text }}
          current={id === current}
          onChoose={onChoose}
          register={register}
        />,
      )
      from = one.at + one.text.length
    }
    if (from < line.text.length) parts.push(line.text.slice(from))
    return parts
  }

  return (
    <ScrollArea className="max-h-64 rounded-lg border border-default bg-sunken">
      {/* The arrows move from number to number: one tab stop for them all. */}
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would add a border and a legend to the output */}
      <div
        role="group"
        aria-label={t("try.output")}
        onKeyDown={move}
        onFocus={(event) => {
          const id = (event.target as HTMLElement).dataset.number
          if (id !== undefined) setFocused(id)
        }}
        className="px-3 py-2 font-mono text-mono-sm text-primary"
      >
        {lines.map((line) => (
          <div key={`${line.source}:${line.index}`} className="whitespace-pre-wrap break-words">
            {segments(line)}
          </div>
        ))}
        <div ref={end} />
      </div>
    </ScrollArea>
  )
}

/** How the try ended, beside its button: `Exit 1 · 12 s`. */
const EndLine = ({
  said,
  tried,
  running,
}: {
  readonly said: Said | null
  readonly tried: Tried
  readonly running: boolean
}) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  if (running) {
    return (
      <span className="text-small text-secondary tabular-nums">
        {t("try.running")} · <Elapsed from={tried.startedAt} />
      </span>
    )
  }
  if (said === null || said._tag === "Failed") return null
  const { output, stopped } = said
  const duration = f.duration(output.durationMs)
  const text =
    output.end === null
      ? stopped
        ? t("try.stopped")
        : null
      : output.end._tag === "Exited"
        ? t("try.exit", { code: output.end.code, duration })
        : output.end._tag === "TimedOut"
          ? t("try.timedOut", { duration })
          : t("try.notStarted")
  return text === null ? null : (
    <span className="text-small text-secondary tabular-nums">{text}</span>
  )
}

/**
 * "What will run" of a loop (`ActionLook.Preview`), in the launch dialog, in the card of a launch
 * drafted in a session and in the form of a loop: `Try it` runs the check once, in the folder the loop would work in,
 * through the core's `TryCommand`; nothing runs without my gesture, and the command stops with
 * `Stop` or when the box closes; it goes on while the form shows another step. Every number of what
 * it printed is a button: a click or `Enter` writes `Until` (`untilFromClick`), which stays a text I
 * can correct. Below, what the loop will do.
 */
export const LoopPreview = ({ plan, choose }: Pick<ActionPreviewProps, "plan" | "choose">) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  const check = textOf(plan.inputs, "check")
  const untilWritten = textOf(plan.inputs, "until")
  const until = untilWritten === "" ? null : parseUntil(untilWritten)
  const mode = textOf(plan.inputs, "mode")
  const place = placeOf(plan)
  const session = plan.request?.session
  const from = useAtomValue(sessionAtom(session ?? ""))
  const beside =
    session &&
    place?.shared &&
    from !== null &&
    from !== undefined &&
    from.cwd === plan.placement?.path

  const attempts = useRef(0)
  const [tried, setTried] = useState<Tried | null>(null)
  const [running, setRunning] = useState(false)
  const [said, setSaid] = useState<Said | null>(null)
  const [slow, setSlow] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  const start = () => {
    if (check === "" || place === null) return
    attempts.current += 1
    const key = tryKeyOf(
      { workspace: place.workspace, path: place.path, command: check },
      attempts.current,
    )
    setTried({ key, command: check, startedAt: serverNow() })
    setSaid(null)
    setSlow(false)
    setRunning(true)
  }
  const stop = () => {
    setRunning(false)
    setSaid((last) => (last?._tag === "Output" ? { ...last, stopped: true } : last))
  }
  const toggle = () => (running ? stop() : start())
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle

  const onResult = (result: AsyncResult.AsyncResult<TryOutput, unknown>) => {
    const loaded = loadableOf(result)
    if (loaded._tag === "Loading") return
    if (loaded._tag === "Failed") {
      setSaid({ _tag: "Failed", error: loaded.error })
      setRunning(false)
      return
    }
    setSaid({ _tag: "Output", output: loaded.value, stopped: false })
    if (loaded.value.end !== null) setRunning(false)
  }

  // Past two minutes, it says I need not wait for it.
  useEffect(() => {
    if (!running) return
    const timer = setTimeout(() => setSlow(true), TRY_SLOW_MS)
    return () => clearTimeout(timer)
  }, [running])

  // Alt+T tries the check, or stops it, from anywhere in the box it is drawn in, while it is in
  // sight: in the form of a loop, its step shown. A command never starts where I don't see it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.metaKey || event.ctrlKey || event.code !== "KeyT") return
      if (root.current?.closest("[hidden]") != null) return
      const box = root.current?.closest('[role="dialog"], form') ?? root.current
      if (box === null || box === undefined) return
      const at = document.activeElement
      if (at !== null && at !== document.body && !box.contains(at)) return
      event.preventDefault()
      toggleRef.current()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const output = said?._tag === "Output" ? said.output : null
  const lines = useMemo(() => (output === null ? [] : tryLinesOf(output)), [output])
  const current = tried !== null && tried.command === check
  const verdict: TryVerdict | null = output === null || !current ? null : verdictOf(output, until)

  const onChoose = (number: NumberAt) => {
    if (output === null) return
    const clicked = untilFromClick(output[number.line.source], number.line.index, number.at)
    choose({ until: untilText(clicked) })
  }

  const why = check === "" ? t("try.noCheck") : place === null ? t("try.noPlace") : undefined

  const notices: Array<{ readonly key: string; readonly text: string; readonly danger?: true }> = []
  if (running && slow) notices.push({ key: "slow", text: t("try.slow") })
  if (verdict?._tag === "NotRun")
    notices.push({ key: "notRun", text: t("try.notRun"), danger: true })
  if (untilWritten !== "" && until === null) {
    notices.push({ key: "until", text: t("issue.until") })
  } else if (verdict?._tag === "Ended" && verdict.noMatch && until !== null) {
    notices.push({ key: "noMatch", text: t("try.noMatch", { words: until.words }) })
  }
  if (verdict?._tag === "Ended" && verdict.passes) {
    notices.push({ key: "passes", text: t("try.passes") })
  }

  const summary: Array<string> = []
  if (check !== "") {
    if (until !== null) {
      const value = verdict?._tag === "Ended" ? verdict.value : null
      if (value !== null) summary.push(t("sum.starts", { value: f.number(value) }))
      const goal = f.number(until.goal)
      summary.push(
        until.op === "="
          ? t("sum.doneAt", { goal })
          : until.op === "<="
            ? t("sum.doneAtMost", { goal })
            : t("sum.doneAtLeast", { goal }),
      )
      summary.push(t("sum.asks", { n: LOOP_LIMITS.askAfter }))
    } else if (untilWritten === "") {
      summary.push(t("sum.noNumber", { n: LOOP_LIMITS.askAfter }))
    }
    summary.push(mode === "auto" ? t("sum.claudeAuto") : t("sum.claude"))
  }
  if (place?.shared === true) summary.push(t("sum.holds", { workspace: place.workspace }))

  return (
    <div ref={root} className="flex flex-col gap-2" data-testid="loop-preview">
      <div className="flex flex-wrap items-center gap-3">
        <code className="min-w-0 flex-1 truncate font-mono text-mono-sm text-primary">
          {check === "" ? "\u00a0" : `$ ${check}`}
        </code>
        <Button
          size="sm"
          icon={running ? Square : Play}
          onClick={toggle}
          shortcut="Alt+T"
          disabledReason={running ? undefined : why}
        >
          {running ? t("try.stop") : t("try.button")}
        </Button>
        {tried === null ? null : <EndLine said={said} tried={tried} running={running} />}
      </div>
      {running && tried !== null ? (
        <TryReader key={tried.key} tryKey={tried.key} onResult={onResult} />
      ) : null}
      {said === null ? (
        tried === null ? (
          <p className="text-small text-secondary">{t("try.before")}</p>
        ) : null
      ) : said._tag === "Failed" ? (
        <InlineNotice tone="danger">
          {t("try.failed")} {said.error}
        </InlineNotice>
      ) : lines.length === 0 ? (
        said.output.end === null ? null : (
          <p className="text-small text-secondary">
            {said.output.end._tag === "NotStarted" ? said.output.end.reason : t("try.empty")}
          </p>
        )
      ) : (
        <TryLines lines={lines} following={running} onChoose={onChoose} />
      )}
      {notices.map((notice) => (
        <InlineNotice key={notice.key} tone={notice.danger ? "danger" : "warning"}>
          {notice.text}
        </InlineNotice>
      ))}
      {beside ? <p className="text-small text-secondary">{t("try.beside")}</p> : null}
      {summary.length === 0 ? null : (
        <p className="text-small text-secondary" aria-live="polite">
          {summary.join(" ")}
        </p>
      )}
    </div>
  )
}
