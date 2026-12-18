import type { RanCommand, RunningCommand, Text } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button, CopyButton, IconButton, LogView, toast } from "@daive/sdk/ui"
import type { CodeOf } from "@daive/sdk/ui/content"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  CircleCheck,
  CircleStop,
  CircleX,
  LoaderCircle,
  type LucideIcon,
  Play,
  SquareTerminal,
  TimerOff,
} from "lucide-react"
import { type ReactNode, useContext, useEffect, useState } from "react"
import {
  runCommandAtom,
  sessionCommandAtom,
  sessionCommandFreeAtom,
  sessionCommandRunAtom,
  stopCommandAtom,
} from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { type EndLook, endLookOf, runnableOf } from "../../model/shellModel.ts"
import { ConversationSession } from "./folds.tsx"
import { LAZY_BLOCK } from "./Messages.tsx"

/** No session drawn: nothing runs. */
const NO_COMMAND = Atom.make(AsyncResult.success<RunningCommand | null>(null))
const NO_RUN = Atom.make<string | null>(null)
const NOT_FREE = Atom.make(false)

/** What I can do with commands in the session whose conversation is drawn. */
export interface SessionCommands {
  /** Whether a command can start now: connected, and none under way. */
  readonly free: boolean
  /** Runs `command` in my shell; with `request`, as the answer to that request of Claude's. */
  readonly run: (command: string, request?: string) => Promise<Text | null>
  /** Stops the command under way. */
  readonly stop: () => Promise<Text | null>
}

/**
 * The commands of the session whose conversation is drawn (`ConversationSession`); `null` outside
 * one, where nothing can run. It changes when a command starts or ends, never with what it prints.
 */
export const useSessionCommands = (): SessionCommands | null => {
  const id = useContext(ConversationSession)
  const running = useAtomValue(id === "" ? NO_RUN : sessionCommandRunAtom(id))
  const free = useAtomValue(id === "" ? NOT_FREE : sessionCommandFreeAtom(id))
  const run = useAtomSet(runCommandAtom, { mode: "promiseExit" })
  const stop = useAtomSet(stopCommandAtom, { mode: "promiseExit" })
  if (id === "") return null
  return {
    free,
    run: async (command, request) =>
      failureTextOf(
        await run({ payload: request === undefined ? { id, command } : { id, command, request } }),
      ),
    stop: async () =>
      running === null ? null : failureTextOf(await stop({ payload: { id, run: running } })),
  }
}

/** The command under way in the session drawn, with what it printed so far: its card alone reads it. */
export const useLiveCommand = (): RunningCommand | null => {
  const id = useContext(ConversationSession)
  const watched = useAtomValue(id === "" ? NO_COMMAND : sessionCommandAtom(id))
  return AsyncResult.isSuccess(watched) ? watched.value : null
}

const END_ICONS: Readonly<Record<EndLook["key"], LucideIcon>> = {
  shellSucceeded: CircleCheck,
  shellFailed: CircleX,
  shellStopped: CircleStop,
  shellTimedOut: TimerOff,
  shellNotStarted: CircleX,
}

const END_TONES: Readonly<Record<EndLook["tone"], string>> = {
  success: "text-success",
  danger: "text-danger",
  warning: "text-warning",
}

const END_DOTS: Readonly<Record<EndLook["tone"], string>> = {
  success: "text-success-dot",
  danger: "text-danger-dot",
  warning: "text-warning-dot",
}

/** How a command ended, in words beside its icon (never by its color alone). */
export const useEndWords = () => {
  const t = useT(SessionsWebMessages)
  return (look: EndLook): string => {
    switch (look.key) {
      case "shellFailed":
        return t("shellFailed", { code: look.code })
      case "shellTimedOut":
        return t("shellTimedOut", { minutes: look.minutes })
      default:
        return t(look.key)
    }
  }
}

/** How a command ended: its icon and words, in its tone. */
export const EndChip = ({ look }: { readonly look: EndLook }) => {
  const words = useEndWords()
  const Icon = END_ICONS[look.key]
  return (
    <span className={`flex shrink-0 items-center gap-1 ${END_TONES[look.tone]}`}>
      <Icon aria-hidden className={`size-3.5 shrink-0 ${END_DOTS[look.tone]}`} />
      {words(look)}
    </span>
  )
}

/** A stream of a command: its title, its text, copied on hover. */
const Stream = ({
  title,
  text,
  danger = false,
}: {
  readonly title: string
  readonly text: string
  readonly danger?: boolean
}) => {
  const t = useT(SessionsWebMessages)
  return (
    <div className="group/stream flex min-w-0 flex-col gap-1">
      <p className="text-caption font-medium tracking-wide text-tertiary uppercase">{title}</p>
      <div className="relative">
        <pre
          className={`max-h-64 overflow-auto rounded-md bg-sunken px-2.5 py-2 font-mono text-[11px] leading-relaxed break-words whitespace-pre-wrap ${
            danger ? "text-danger" : "text-primary"
          }`}
        >
          {text}
        </pre>
        {/* Its own box: the button's frame is `relative`, which would put it in the flow. */}
        <div className="absolute top-1 right-1 opacity-0 transition-opacity group-hover/stream:opacity-100 focus-within:opacity-100">
          <CopyButton value={text} label={t("copy")} />
        </div>
      </div>
    </div>
  )
}

/** What a command printed: its output, its error output, or "No output". */
export const CommandOutput = ({
  stdout,
  stderr,
}: {
  readonly stdout: string
  readonly stderr: string
}) => {
  const t = useT(SessionsWebMessages)
  const out = stdout.replace(/\n+$/, "")
  const err = stderr.replace(/\n+$/, "")
  if (out.trim() === "" && err.trim() === "") {
    return <p className="text-small text-tertiary italic">{t("noOutput")}</p>
  }
  return (
    <>
      {out.trim() === "" ? null : <Stream title={t("shellStdout")} text={out} />}
      {err.trim() === "" ? null : <Stream title={t("shellStderr")} text={err} danger />}
    </>
  )
}

/** The command itself, as a prompt line. */
const CommandLine = ({ command }: { readonly command: string }) => (
  <pre className="overflow-x-auto rounded-md bg-sunken px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-primary">
    <span aria-hidden className="text-tertiary select-none">
      ${" "}
    </span>
    {command}
  </pre>
)

/** A command I ran myself, sent to Claude: on my side, as my messages, its end in its header. */
export const RanCommandCard = ({ command }: { readonly command: RanCommand }) => {
  const t = useT(SessionsWebMessages)
  const look = endLookOf(command.end)
  return (
    <div className={`flex justify-end ${LAZY_BLOCK}`}>
      <section
        aria-label={t("shellRan")}
        className="flex w-full max-w-[85%] min-w-0 flex-col gap-2 rounded-2xl rounded-br-md bg-raised px-3 py-2.5 ring-1 ring-working-line/60 ring-inset"
      >
        <header className="flex min-w-0 items-center gap-2 text-small">
          <SquareTerminal aria-hidden className="size-3.5 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate font-medium text-secondary">
            {t("shellRan")}
          </span>
          {look === null ? null : <EndChip look={look} />}
          <CopyButton value={command.command} label={t("copy")} />
        </header>
        <CommandLine command={command.command} />
        <CommandOutput stdout={command.stdout} stderr={command.stderr} />
      </section>
    </div>
  )
}

/** The time since `since`, every second. */
const useElapsed = (since: number) => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return Math.max(0, now - since)
}

/**
 * A command under way: what it prints as it prints it, for how long it runs, and "Stop".
 * `framed`: a card of its own on my side; otherwise drawn inside a request's card.
 */
export const LiveCommandCard = ({
  live,
  onStop,
  framed = true,
}: {
  readonly live: RunningCommand
  readonly onStop: () => Promise<Text | null>
  readonly framed?: boolean
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const elapsed = useElapsed(live.startedAt)
  const [stopping, setStopping] = useState(false)
  const [error, setError] = useState<Text | null>(null)
  const stop = async () => {
    setStopping(true)
    const failed = await onStop()
    setError(failed)
    if (failed !== null) setStopping(false)
  }
  const body = (
    <div className="flex min-w-0 flex-col gap-2">
      <header className="flex min-w-0 items-center gap-2 text-small">
        <LoaderCircle
          aria-hidden
          className="size-3.5 shrink-0 animate-spin text-working-dot motion-reduce:animate-none"
        />
        <span role="status" className="min-w-0 flex-1 truncate font-medium text-secondary">
          {t("shellRunning")}
          <span className="font-normal text-tertiary tabular-nums">
            {" · "}
            {t("shellSince", { duration: f.duration(elapsed) })}
          </span>
        </span>
        <Button
          size="sm"
          variant="secondary"
          icon={CircleStop}
          pending={stopping}
          onClick={() => void stop()}
        >
          {t("shellStop")}
        </Button>
      </header>
      <CommandLine command={live.command} />
      <LogView
        text={live.stdout}
        empty={t("shellNothingYet")}
        aria-label={t("shellStdout")}
        className="max-h-64"
      />
      {live.stderr.trim() === "" ? null : (
        <Stream title={t("shellStderr")} text={live.stderr.replace(/\n+$/, "")} danger />
      )}
      {error === null ? null : (
        <p className="text-small text-danger">
          <TextView text={error} />
        </p>
      )}
    </div>
  )
  return framed ? (
    <div className="flex justify-end">
      <section
        aria-label={t("shellRunning")}
        className="w-full max-w-[85%] min-w-0 rounded-2xl rounded-br-md border border-working-line bg-working-soft/40 px-3 py-2.5"
      >
        {body}
      </section>
    </div>
  ) : (
    body
  )
}

/** The command I run from the composer or a block, while it runs (one from a request shows in its card). */
export const LiveCommand = () => {
  const commands = useSessionCommands()
  const live = useLiveCommand()
  if (commands === null || live === null || live.request !== null) return null
  return <LiveCommandCard live={live} onStop={commands.stop} />
}

/**
 * ▶ on a block of commands Claude wrote: runs it in my shell, its output to Claude. It reads
 * whether a command can start, never what one prints.
 */
const RunBlockButton = ({ command }: { readonly command: string }) => {
  const t = useT(SessionsWebMessages)
  const id = useContext(ConversationSession)
  const free = useAtomValue(id === "" ? NOT_FREE : sessionCommandFreeAtom(id))
  const run = useAtomSet(runCommandAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  if (id === "") return null
  const start = async () => {
    setPending(true)
    const failed = failureTextOf(await run({ payload: { id, command } }))
    setPending(false)
    if (failed !== null) toast({ tone: "danger", title: <TextView text={failed} /> })
  }
  return (
    <IconButton
      icon={Play}
      size="sm"
      label={`${t("shellRunMine")} · ${t("shellRunBlockHint")}`}
      pending={pending}
      disabledReason={free ? undefined : t("shellRunning")}
      onClick={() => void start()}
    />
  )
}

/**
 * What a code block of Claude's lets me do besides copying it: run it, when it holds shell
 * commands. Stable: `Markdown` draws the text again when it changes.
 */
export const runBlockAction = (code: CodeOf): ReactNode => {
  const command = runnableOf(code.language, code.text)
  return command === null ? null : <RunBlockButton command={command} />
}
