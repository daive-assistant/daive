import {
  type Session,
  sessionActivityOf,
  sessionStatusLookOf,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { CountBadge, DaiveLoader, IconButton, Popover, toast } from "@daive/sdk/ui"
import {
  Countdown,
  failureTextOf,
  hrefOf,
  markWordOf,
  navigate,
  pluginRoute,
  ReceiptMark,
  routeOf,
  StateMark,
  sessionMarkOf,
  usePath,
  useSlots,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { ChevronDown, MessagesSquare, X } from "lucide-react"
import { useState } from "react"
import { closeSessionAtom, openSessionsAtom } from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import { activeSummaryOf, awaitedOf, closeChoiceOf, placeOf } from "../model/sessionsModel.ts"
import { wakesAtOf } from "../model/sleepModel.ts"
import { CloseSessionDialog } from "./CloseSessionDialog.tsx"

/** One active session in the menu: a link to its page, and "Close" while it does not work. */
const Row = ({
  session,
  current,
  onOpen,
  onClose,
}: {
  readonly session: Session
  readonly current: boolean
  readonly onOpen: () => void
  readonly onClose: (session: Session) => void
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const look = sessionStatusLookOf(session)
  const place = placeOf(session)
  const idle = look === "idle" || look === "new"
  const { refused } = closeChoiceOf(session)
  const [first] = session.pending
  // What it waits on, by its icon: a question, a plan, my approval.
  const mark = sessionMarkOf(look, first === undefined ? null : awaitedOf(first))
  const status = text(markWordOf(mark))
  // Asleep: in how long it wakes at the latest.
  const wakes = look === "asleep" ? wakesAtOf(session) : null
  return (
    <li
      className={`flex items-center gap-1 rounded-md pr-1 transition-colors ${
        current ? "bg-selected" : "hover:bg-hover"
      }`}
    >
      <a
        href={hrefOf(`/sessions/${session.id}`)}
        aria-current={current ? "page" : undefined}
        title={[session.title, status, session.cwd].join("\n")}
        onClick={onOpen}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 pl-2 focus-visible:outline-2 focus-visible:outline-focus"
      >
        <StateMark {...mark} size="sm" iconOnly />
        <span
          className={`min-w-0 truncate font-medium ${idle ? "text-secondary" : "text-primary"}`}
        >
          {session.title}
        </span>
        <ReceiptMark
          receipt={session.receipt}
          working={sessionActivityOf(session) === "working"}
          iconOnly
        />
        {wakes === null ? null : (
          <Countdown at={wakes} className="shrink-0 text-small text-tertiary" />
        )}
        {/* The name truncates, never where it works: "fix-the-rounding… api". */}
        {place === null ? null : (
          <span
            className={`max-w-32 shrink-0 truncate text-tertiary ${place.mono ? "font-mono text-mono-sm" : ""}`}
          >
            {place.text}
          </span>
        )}
      </a>
      <IconButton
        icon={X}
        size="xs"
        label={t("activeClose", { name: session.title })}
        disabledReason={refused === null ? undefined : t(refused)}
        onClick={() => onClose(session)}
      />
    </li>
  )
}

/**
 * The active sessions, in the sidebar under the search: one button that counts them, spins while
 * one works and says how many wait for me; it opens their list, waiting for me first, where I go
 * to one or close it, then the plugins' links (`WebPlugin.openSessionsLinks`). Nothing while none
 * is open. `rail`: its icon alone, with the count.
 */
export const ActiveSessionsMenu = ({ mode }: { readonly mode: "full" | "rail" }) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const active = useAtomValue(openSessionsAtom)
  const { openSessionsLinks } = useSlots()
  const path = routeOf(usePath())
  const close = useAtomSet(closeSessionAtom, { mode: "promiseExit" })
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState<Session | null>(null)
  if (active.length === 0) return null
  const summary = activeSummaryOf(active)
  const waiting =
    summary.waiting === 0
      ? null
      : t("activeWaiting", { count: summary.waiting, waitingFor: "mixed" })
  const count = t("activeCount", { count: summary.total })
  const icon =
    summary.working > 0 ? (
      <DaiveLoader
        aria-hidden
        className="size-4 shrink-0 animate-rock text-working-dot motion-reduce:animate-none"
      />
    ) : (
      <MessagesSquare aria-hidden className="size-4 shrink-0 text-tertiary" />
    )
  const tone =
    waiting === null
      ? "ring-default hover:bg-default/60 data-[state=open]:bg-default/60"
      : "bg-waiting-soft ring-waiting-line"
  const closeNow = async (session: Session, worktree: "keep" | "remove"): Promise<Text | null> => {
    const exit = await close({ payload: { id: session.id, worktree } })
    if (Exit.isSuccess(exit)) {
      setClosing(null)
      if (path.startsWith(`/sessions/${session.id}`)) navigate("/sessions")
    }
    return failureTextOf(exit)
  }
  const onClose = (session: Session) => {
    if (session.worktree?.owned === true) {
      // Keep or remove its worktree: asked in the dialog, over the page.
      setOpen(false)
      setClosing(session)
      return
    }
    void closeNow(session, "keep").then((failure) => {
      if (failure !== null) toast({ title: text(failure), tone: "danger" })
    })
  }
  return (
    <>
      <Popover
        open={open}
        onOpenChange={setOpen}
        side={mode === "rail" ? "right" : "bottom"}
        // The panel takes the focus, not the first "Close": its tooltip would open at once.
        focusPanel
        className="w-96 max-w-[calc(100vw-16px)] p-1.5"
        aria-label={t("activeLabel")}
        trigger={
          mode === "rail" ? (
            <button
              type="button"
              aria-label={waiting === null ? count : `${count} · ${waiting}`}
              title={waiting === null ? count : `${count} · ${waiting}`}
              className={`relative flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 transition-colors focus-visible:outline-2 focus-visible:outline-focus ${tone}`}
            >
              {icon}
              <CountBadge
                count={waiting === null ? summary.total : summary.waiting}
                tone={waiting === null ? "accent" : "waiting"}
                label=""
                className="absolute -top-1 -right-1 ring-2 ring-canvas"
              />
            </button>
          ) : (
            <button
              type="button"
              title={t("activeHint")}
              className={`flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 text-small font-medium whitespace-nowrap ring-1 transition-colors ring-inset focus-visible:outline-2 focus-visible:outline-focus ${tone}`}
            >
              {icon}
              <span className="min-w-0 flex-1 truncate text-left text-secondary">
                {count}
                {waiting === null ? null : <span className="text-waiting"> · {waiting}</span>}
              </span>
              <ChevronDown aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            </button>
          )
        }
      >
        <p className="flex flex-wrap items-center gap-x-1.5 px-2 pt-1 pb-1.5 text-small font-medium text-secondary">
          {count}
          {summary.working === 0 ? null : (
            <span className="text-working">· {t("activeWorking", { count: summary.working })}</span>
          )}
          {summary.waiting === 0 ? null : (
            <span className="text-waiting">
              · {t("activeWaiting", { count: summary.waiting, waitingFor: summary.waitingFor })}
            </span>
          )}
        </p>
        <ul className="flex flex-col gap-0.5 text-small">
          {active.map((session) => (
            <Row
              key={session.id}
              session={session}
              current={
                path === `/sessions/${session.id}` || path.startsWith(`/sessions/${session.id}/`)
              }
              onOpen={() => setOpen(false)}
              onClose={onClose}
            />
          ))}
        </ul>
        {openSessionsLinks.length === 0 ? null : (
          <ul className="mt-1.5 flex flex-col gap-0.5 border-t border-subtle pt-1.5 text-small">
            {openSessionsLinks.map(({ plugin, value: link }, index) => {
              const Icon = link.icon
              return (
                <li key={`${plugin}:${String(index)}`}>
                  <a
                    href={hrefOf(pluginRoute(plugin, link.path))}
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-primary transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
                  >
                    <Icon aria-hidden className="size-4 shrink-0 text-secondary" />
                    <TextView text={link.label} />
                  </a>
                </li>
              )
            })}
          </ul>
        )}
      </Popover>
      {closing === null ? null : (
        <CloseSessionDialog
          session={closing}
          open
          onOpenChange={(next) => {
            if (!next) setClosing(null)
          }}
          onClose={(worktree) => closeNow(closing, worktree)}
        />
      )}
    </>
  )
}
