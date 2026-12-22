import { type CheckAttempt, ChecksMessages, type Run, type RunChecks } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { DaiveLoader, Disclosure, ErrorState, LogView, SkeletonText } from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  CircleCheck,
  CircleStop,
  CircleX,
  type LucideIcon,
  ShieldCheck,
  ShieldExclamationPoint,
  ShieldOff,
  ShieldX,
  TriangleAlert,
  Wrench,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { checkFreshnessAtom, freshnessKeyOf, runChecksAtom } from "../data/checks.ts"
import {
  attemptKey,
  type CheckLook,
  type CheckNote,
  type CheckStateLine,
  checkStateOf,
  endTextOf,
  freshnessAsked,
  freshnessNoteOf,
  type HeldChecks,
  movedNoteOf,
  openAtFirst,
  repairChangeOf,
  shownOutput,
} from "../model/checkModel.ts"
import { SeenLine } from "./SeenCard.tsx"
import { useNow } from "./useNow.ts"

/** The icon of each look of the checks: never their color alone. */
const ICONS: Readonly<Record<CheckLook, LucideIcon>> = {
  checking: DaiveLoader,
  repairing: Wrench,
  passed: ShieldCheck,
  flaky: ShieldExclamationPoint,
  failed: ShieldX,
  skipped: ShieldOff,
  stopped: CircleStop,
}

/** The text class of each tone of the card's first line. */
const TONE_TEXT: Readonly<Record<CheckStateLine["tone"], string>> = {
  neutral: "text-secondary",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
}

/** What a command printed, each stream as plain text; a line when it printed nothing. */
const Printed = ({ stdout, stderr }: { readonly stdout: string; readonly stderr: string }) => {
  const t = useT(ChecksMessages)
  if (stdout === "" && stderr === "") {
    return <p className="text-small text-tertiary">{t("printedNothing")}</p>
  }
  return (
    <div className="flex flex-col gap-2">
      {stdout === "" ? null : (
        <LogView text={shownOutput(stdout)} aria-label={t("stdout")} empty={null} />
      )}
      {stderr === "" ? null : (
        <LogView text={shownOutput(stderr)} aria-label={t("stderr")} empty={null} />
      )}
    </div>
  )
}

/** A line beside the rounds: a warning says so by its icon too, never by its color alone. */
const NoteLine = ({ note }: { readonly note: CheckNote }) => (
  <p
    className={`flex min-w-0 items-start gap-2 text-small ${note.tone === "warning" ? "text-warning" : "text-secondary"}`}
  >
    {note.tone === "warning" ? (
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
    ) : (
      <span aria-hidden className="size-4 shrink-0" />
    )}
    <span className="min-w-0 break-words">
      <TextView text={note.text} />
    </span>
  </p>
)

/** One command of a round: a button that unfolds what it printed. */
const AttemptRow = ({
  attempt,
  open,
  onOpenChange,
}: {
  readonly attempt: CheckAttempt
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}) => {
  const f = useFormatters()
  const t = useT(ChecksMessages)
  const last = attempt.second ?? attempt
  const passed = last.end._tag === "Exited" && last.end.code === 0
  const Icon = passed ? CircleCheck : CircleX
  return (
    <Disclosure
      open={open}
      onOpenChange={onOpenChange}
      title={
        <span className="inline-flex min-w-0 items-center gap-2">
          <Icon
            aria-hidden
            className={`size-4 shrink-0 ${passed ? "text-success" : "text-danger"}`}
          />
          <span className="font-mono text-mono-sm">{attempt.name}</span>
          <span className="min-w-0 truncate font-mono text-mono-sm text-tertiary">
            {attempt.run}
          </span>
        </span>
      }
      meta={
        <>
          <TextView text={endTextOf(last.end, (n) => f.number(n, { maximumFractionDigits: 1 }))} />
          {" · "}
          {f.duration(last.durationMs)}
        </>
      }
    >
      {attempt.second === null ? (
        <Printed stdout={attempt.stdout} stderr={attempt.stderr} />
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-caption text-tertiary">
            {t("firstTry")}{" "}
            <TextView
              text={endTextOf(attempt.end, (n) => f.number(n, { maximumFractionDigits: 1 }))}
            />
          </p>
          <Printed stdout={attempt.stdout} stderr={attempt.stderr} />
          <p className="text-caption text-tertiary">{t("secondTry")}</p>
          <Printed stdout={attempt.second.stdout} stderr={attempt.second.stderr} />
        </div>
      )}
    </Disclosure>
  )
}

/** The commands of a round under way: the one running with what it prints, those after it waiting. */
const UnderWay = ({ run, held }: { readonly run: Run; readonly held: HeldChecks }) => {
  const t = useT(ChecksMessages)
  const current = run.checked?.current ?? null
  const commands = run.checks?.commands ?? []
  const at = current === null ? -1 : commands.findIndex((one) => one.name === current.name)
  if (at < 0) return null
  const live = held.live !== null && held.live.name === current?.name ? held.live : null
  return (
    <ul className="flex flex-col gap-2" aria-label={t("title")}>
      {commands.slice(at).map((command, index) => (
        <li key={command.name} className="flex flex-col gap-1.5">
          <span className="inline-flex min-w-0 items-center gap-2 text-body">
            {index === 0 ? (
              <DaiveLoader
                aria-hidden
                className="size-4 shrink-0 text-secondary motion-safe:animate-rock"
              />
            ) : (
              <span aria-hidden className="size-4 shrink-0" />
            )}
            <span className="font-mono text-mono-sm text-primary">{command.name}</span>
            <span className="min-w-0 truncate font-mono text-mono-sm text-tertiary">
              {command.run}
            </span>
            <span className="ml-auto shrink-0 text-small text-tertiary">
              {index === 0 ? t("end.running") : t("end.waits")}
            </span>
          </span>
          {index === 0 ? (
            <div className="pl-6">
              <LogView
                text={shownOutput(`${live?.stdout ?? ""}${live?.stderr ?? ""}`)}
                aria-label={t("stdout")}
                empty={t("printedNothing")}
              />
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/**
 * The one repair: which commands Claude got the output of, the link to its session, why it did
 * not finish when it did not, and what it changed (a test, named first as a warning).
 */
const RepairLine = ({ repair }: { readonly repair: NonNullable<RunChecks["repair"]> }) => {
  const t = useT(ChecksMessages)
  const change = repairChangeOf(repair.changed)
  return (
    <div className="flex flex-col gap-0.5 text-small">
      <p className="flex min-w-0 items-center gap-2 text-secondary">
        <Wrench aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0">{t("repair.asked", { names: repair.failed.join(", ") })}</span>
        {repair.session === null ? null : (
          <a
            href={hrefOf(`/sessions/${encodeURIComponent(repair.session)}`)}
            className="ml-auto shrink-0 text-link hover:underline"
          >
            {t("repair.session")}
          </a>
        )}
      </p>
      {repair.error === null ? null : (
        <p className="pl-6 text-warning">
          <TextView text={ChecksMessages.text("repair.failed", { reason: repair.error })} />
        </p>
      )}
      {change === null ? null : <NoteLine note={change} />}
    </div>
  )
}

/**
 * Every round the checks kept, the newest last, each command folded but the one to read first; the
 * repair after the round it followed.
 */
const Rounds = ({ held }: { readonly held: HeldChecks }) => {
  const f = useFormatters()
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(new Map())
  const first = openAtFirst(held.kept)
  const rounds = held.kept?.rounds ?? []
  const repair = held.kept?.repair ?? null
  // A repair whose round is no longer kept shows first.
  const early = repair !== null && !rounds.some((round) => round.n === repair.afterRound)
  return [
    early ? <RepairLine key="repair" repair={repair} /> : null,
    ...rounds.map((round) => (
      <section key={round.n} className="flex flex-col gap-1">
        <h4 className="text-small font-medium text-secondary">
          <TextView text={ChecksMessages.text("round", { n: round.n, at: f.time(round.at) })} />
        </h4>
        {round.attempts.map((attempt) => {
          const key = attemptKey(round.n, attempt.name)
          return (
            <AttemptRow
              key={key}
              attempt={attempt}
              open={opened.get(key) ?? key === first}
              onOpenChange={(open) => setOpened((now) => new Map(now).set(key, open))}
            />
          )
        })}
        {(() => {
          const moved = movedNoteOf(round)
          return moved === null ? null : <NoteLine note={moved} />
        })()}
        {repair !== null && repair.afterRound === round.n ? <RepairLine repair={repair} /> : null}
      </section>
    )),
  ]
}

/** How often the folder is read again when I come back to the page, at most. */
const FRESHNESS_EVERY_MS = 10_000

/**
 * Whether the folder still holds the files the last round saw: read once each round ended, and
 * again when I come back to the page, once every 10 s at most. Nothing while it is read or when it
 * could not be.
 */
const Freshness = ({ run, rounds }: { readonly run: string; readonly rounds: number }) => {
  const atom = checkFreshnessAtom(freshnessKeyOf(run, rounds))
  const read = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const readAt = useRef(Date.now())
  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== "visible") return
      const now = Date.now()
      if (now - readAt.current < FRESHNESS_EVERY_MS) return
      readAt.current = now
      refresh()
    }
    document.addEventListener("visibilitychange", again)
    window.addEventListener("focus", again)
    return () => {
      document.removeEventListener("visibilitychange", again)
      window.removeEventListener("focus", again)
    }
  }, [refresh])
  return Option.match(AsyncResult.value(read), {
    onNone: () => null,
    onSome: (freshness) => {
      const note = freshnessNoteOf(freshness)
      return (
        <p
          data-testid="check-freshness"
          className={`text-small ${note.tone === "warning" ? "text-warning" : "text-tertiary"}`}
        >
          <TextView text={note.text} />
        </p>
      )
    },
  })
}

/**
 * « Checked by Daive »: where the checks of a run stand, and each round they ran, with what each
 * command printed as plain text (the first that did not pass in the last round unfolded); the
 * command under way with what it prints as it runs; what Daive saw of its sessions as its last line,
 * since it takes the place of « Seen by Daive ». Only for a run whose action declares checks.
 */
export const CheckCard = ({ run }: { readonly run: Run }) => {
  const t = useT(ChecksMessages)
  const f = useFormatters()
  const atom = runChecksAtom(run.id)
  const read = useAtomValue(atom)
  const retry = useAtomRefresh(atom)
  const checking = run.checked?.state === "checking" && run.status === "running"
  const now = useNow(checking)
  // A failure after a success keeps what was already read, with the failure above it.
  const held = AsyncResult.value(read)
  const state = checkStateOf(
    run,
    Option.match(held, { onNone: () => null, onSome: (one) => one.kept }),
    now,
    f.duration,
  )
  const Icon = state === null ? null : ICONS[state.look]
  return (
    <section
      data-testid="run-checks"
      aria-label={t("title")}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-default bg-raised px-4 py-3 shadow-xs"
    >
      <header className="flex min-w-0 flex-col gap-1">
        <h3 className="text-small font-medium text-tertiary">{t("title")}</h3>
        {state === null || Icon === null ? null : (
          <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p
              className={`flex min-w-0 items-center gap-2 text-body font-medium ${TONE_TEXT[state.tone]}`}
            >
              <Icon
                aria-hidden
                className={`size-4 shrink-0 ${state.look === "checking" ? "motion-safe:animate-rock" : ""}`}
              />
              <span className="min-w-0">
                <TextView text={state.text} />
              </span>
            </p>
            {Option.match(held, {
              onNone: () => null,
              onSome: (one) =>
                freshnessAsked(run, one.kept) ? (
                  <Freshness run={run.id} rounds={one.kept?.rounds.at(-1)?.n ?? 0} />
                ) : null,
            })}
          </div>
        )}
      </header>
      {AsyncResult.isInitial(read) ? <SkeletonText lines={2} /> : null}
      {AsyncResult.isFailure(read) ? (
        <ErrorState
          title={t("loadFailed")}
          message={<TextView text={causeTextOf(read.cause)} />}
          onRetry={retry}
        />
      ) : null}
      {Option.match(held, {
        onNone: () => null,
        onSome: (one) => (
          <>
            <Rounds held={one} />
            {checking ? <UnderWay run={run} held={one} /> : null}
          </>
        ),
      })}
      <SeenLine run={run} />
    </section>
  )
}
