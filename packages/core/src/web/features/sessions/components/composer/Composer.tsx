import {
  type EventKind,
  isConditional,
  isPaused,
  type MoveTo,
  type QueuedMessage,
  ranCommandOf,
  type SendWhenRequest,
  type Session,
  type Text,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, IconButton, Input, List, type MovedTo, Tooltip } from "@daive/sdk/ui"
import {
  type Completion,
  eventKindsValueAtom,
  SdkWebMessages,
  useActionLooks,
  useSlots,
} from "@daive/sdk/web"
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  AlarmClock,
  ArrowUp,
  Clock,
  ListPlus,
  Pause,
  Pencil,
  Play,
  Send,
  Square,
  SquareTerminal,
  TriangleAlert,
  X,
} from "lucide-react"
import {
  type KeyboardEvent,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { ReviewsWebMessages } from "../../../reviews/index.ts"
import {
  composerCaretAtom,
  composerFocused,
  composerInsertedAtom,
  mountComposer,
} from "../../data/composers.ts"
import { composerTextAtom } from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { commandQueryOf } from "../../model/commandModel.ts"
import { reviewOfMessage } from "../../model/conversationModel.ts"
import { mentionAt, replaceMention } from "../../model/mentionModel.ts"
import { REFUSED_MS } from "../../model/nowModel.ts"
import { composerStateOf, firstLine, putBack, takeQueued } from "../../model/sessionsModel.ts"
import { composerCommandOf } from "../../model/shellModel.ts"
import { queuedLookOf, sendWhenAgainOf } from "../../model/sleepModel.ts"
import { useSessionCommands } from "../conversation/Commands.tsx"
import { useRetryPausedTurn } from "../now/NowDock.tsx"
import { CommandMenu, type CommandMenuHandle } from "./CommandMenu.tsx"
import { MentionMenu, type MentionMenuHandle } from "./MentionMenu.tsx"
import { MyLaunch } from "./MyLaunch.tsx"
import { ResultsChip } from "./ResultsChip.tsx"
import { myLaunchAtom, runMentionOf } from "./runMention.ts"
import { SEND_WHEN_DEFAULTS, SendWhen, type SendWhenStart } from "./SendWhen.tsx"
import { subagentMentionOf } from "./subagentMention.ts"

/** What the composer does on the server; each gives back why it failed, if it did. */
export interface ComposerActions {
  /** With `when`, it leaves once that happens ("Send when…"). */
  readonly send: (text: string, when?: SendWhenRequest) => Promise<Text | null>
  readonly stop: () => Promise<Text | null>
  readonly removeQueued: (message: string) => Promise<Text | null>
  /** Writes a queued message again, at its place. */
  readonly editQueued: (message: string, text: string) => Promise<Text | null>
  readonly moveQueued: (message: string, to: MoveTo) => Promise<Text | null>
  /** The turn under way stops, and this message starts the next one. */
  readonly sendQueuedNow: (message: string) => Promise<Text | null>
  /** What waited for my word leaves, in its turn (Send all). */
  readonly releaseQueue: () => Promise<Text | null>
}

/** The field grows from 40 px to 256 px (`min-h-10 max-h-64`), then scrolls. */
const MIN_HEIGHT = 40
const MAX_HEIGHT = 256

/** A queued message in one line: a command I ran, as I would type it (`! pnpm test`). */
const queuedLine = (text: string): string => {
  const ran = ranCommandOf(text)
  return ran === null ? firstLine(text) : `! ${firstLine(ran.command)}`
}

/** Where a queued message goes once moved: after the one above it, else at the top. */
const queuedMoveOf = (to: MovedTo): MoveTo =>
  to.before === null ? { _tag: "First" } : { _tag: "After", run: to.before }

/** A queued message written again in its row: Enter keeps it, Escape leaves it as it was. */
const QueuedEdit = ({
  message,
  onDone,
}: {
  readonly message: QueuedMessage
  /** `null`: left as it was. */
  readonly onDone: (text: string | null) => void
}) => {
  const t = useT(SessionsWebMessages)
  const [text, setText] = useState(message.text)
  return (
    <Input
      size="sm"
      aria-label={t("editQueuedField")}
      value={text}
      autoFocus
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault()
          onDone(text.trim() === "" || text === message.text ? null : text)
        }
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          onDone(null)
        }
      }}
      onBlur={() => onDone(null)}
      className="min-w-0 flex-1"
    />
  )
}

/**
 * The messages queued behind the turn under way, or waiting for a place or for my word, as rows I
 * put in order (by the grip, or `Alt+↑` / `Alt+↓`): each written again at its place, sent now, or
 * removed. Kept after a restart or a failed turn, they say so, with Send all and Discard.
 */
const QueueRows = ({
  queued,
  paused,
  kept,
  failed,
  actions,
  onError,
  onEditWhen,
}: {
  readonly queued: ReadonlyArray<QueuedMessage>
  /** The turn waits for Claude's usage limit: the first message relaunches it. */
  readonly paused: boolean
  /** They wait for my word: nothing leaves until I say so. */
  readonly kept: boolean
  /** The last turn failed (else, Daive restarted): what the band says. */
  readonly failed: boolean
  readonly actions: ComposerActions
  readonly onError: (why: Text | null) => void
  /** Edit of a message sent "when": back in the field, with "Send when…" open on its condition. */
  readonly onEditWhen: (message: QueuedMessage) => void
}) => {
  const t = useT(SessionsWebMessages)
  const r = useT(ReviewsWebMessages)
  /** A review sent from the Changes tab is said by its round; it can be removed, not edited. */
  const lineOf = (text: string) => {
    const review = reviewOfMessage(text)
    return review === null
      ? queuedLine(text)
      : r("roundShort", { round: review.round, notes: review.notes })
  }
  const [editing, setEditing] = useState<string | null>(null)
  const ordinary = queued.filter((message) => !isConditional(message))
  const later = queued.filter(isConditional)
  const discard = async () => {
    for (const message of ordinary) {
      const failure = await actions.removeQueued(message.id)
      if (failure !== null) return onError(failure)
    }
  }
  return (
    <div className="flex flex-col gap-1">
      {kept ? (
        <p
          role="status"
          className="flex min-w-0 items-center gap-2 rounded-lg bg-sunken/60 py-1 pr-1 pl-2.5 text-small text-secondary"
        >
          <Pause aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">
            {failed ? t("queueKeptFailed") : t("queueKeptRestart")}
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => onError(await actions.releaseQueue())}
          >
            {t("queueSendAll")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void discard()}>
            {t("queueDiscard")}
          </Button>
        </p>
      ) : null}
      {ordinary.length === 0 ? null : (
        <div className="max-h-32 overflow-y-auto">
          <List
            variant="plain"
            aria-label={t("queuedList")}
            items={ordinary}
            getKey={(message) => message.id}
            sortable={{
              nameOf: (message) => lineOf(message.text),
              onMove: async (ids, to) => {
                const [id] = ids
                return id === undefined ? null : actions.moveQueued(id, queuedMoveOf(to))
              },
            }}
            renderRow={(message, { sort }) => {
              const index = ordinary.indexOf(message)
              return (
                <div className="flex min-w-0 items-center gap-2 rounded-lg bg-sunken/60 py-1 pr-1 pl-1 text-small">
                  {sort?.handle ?? null}
                  <Clock aria-hidden className="size-3.5 shrink-0 text-working-dot" />
                  <span className="shrink-0 font-medium text-secondary">
                    {paused && index === 0 ? t("queuedResumes") : t("queued")}
                  </span>
                  {editing === message.id ? (
                    <QueuedEdit
                      message={message}
                      onDone={async (text) => {
                        setEditing(null)
                        if (text !== null) onError(await actions.editQueued(message.id, text))
                      }}
                    />
                  ) : (
                    <span className="min-w-0 flex-1 truncate text-primary" title={message.text}>
                      {lineOf(message.text)}
                    </span>
                  )}
                  <IconButton
                    size="sm"
                    icon={Send}
                    label={t("sendQueuedNow")}
                    onClick={async () => onError(await actions.sendQueuedNow(message.id))}
                  />
                  {reviewOfMessage(message.text) !== null ? null : (
                    <Tooltip content={t("editQueuedHint")}>
                      <IconButton
                        size="sm"
                        icon={Pencil}
                        label={t("editQueued")}
                        tooltip={false}
                        onClick={() => setEditing(message.id)}
                      />
                    </Tooltip>
                  )}
                  <IconButton
                    size="sm"
                    icon={X}
                    label={t("removeQueued")}
                    onClick={async () => onError(await actions.removeQueued(message.id))}
                  />
                </div>
              )
            }}
          />
        </div>
      )}
      {later.map((message) => (
        <LaterRow
          key={message.id}
          message={message}
          actions={actions}
          onError={onError}
          onEdit={() => onEditWhen(message)}
        />
      ))}
    </div>
  )
}

const NO_KINDS: ReadonlyArray<EventKind> = []

/**
 * A message sent "when" something happens: what it waits for, or, expired, that it did not
 * happen in time and waits for me. Send now, Edit (its text and its condition) and Remove.
 */
const LaterRow = ({
  message,
  actions,
  onError,
  onEdit,
}: {
  readonly message: QueuedMessage
  readonly actions: ComposerActions
  readonly onError: (why: Text | null) => void
  readonly onEdit: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const say = useText()
  const kinds = useAtomValue(eventKindsValueAtom) ?? NO_KINDS
  const look = queuedLookOf(message)
  if (look.kind === "turn") return null
  const kind = look.event === null ? undefined : kinds.find((one) => one.name === look.event)
  const event = kind === undefined ? (look.event ?? "") : say(kind.label)
  const about = look.about ?? ""
  const expired = look.kind === "expired"
  const condition =
    look.event === null
      ? t(expired ? "queuedExpiredTime" : "queuedWhenTime", { time: look.deadline })
      : t(expired ? "queuedExpired" : "queuedWhen", { event, about, time: look.deadline })
  return (
    <div
      role={expired ? "alert" : undefined}
      className="flex min-w-0 items-center gap-2 rounded-lg bg-sunken/60 py-1 pr-1 pl-2.5 text-small"
    >
      {expired ? (
        <TriangleAlert aria-hidden className="size-3.5 shrink-0 text-warning" />
      ) : (
        <Clock aria-hidden className="size-3.5 shrink-0 text-secondary" />
      )}
      <span className="shrink-0 font-medium text-secondary">
        {t(expired ? "queuedExpiredLabel" : "queuedWhenLabel")}
      </span>
      <span className="min-w-0 flex-1 truncate" title={message.text}>
        <span className="text-primary">{queuedLine(message.text)}</span>{" "}
        <span className="text-secondary">{condition}</span>
      </span>
      <IconButton
        size="sm"
        icon={Send}
        label={t("sendQueuedNow")}
        onClick={async () => onError(await actions.sendQueuedNow(message.id))}
      />
      {expired ? null : (
        <IconButton size="sm" icon={Pencil} label={t("editQueuedWhen")} onClick={onEdit} />
      )}
      <IconButton
        size="sm"
        icon={X}
        label={t("removeQueued")}
        onClick={async () => onError(await actions.removeQueued(message.id))}
      />
    </div>
  )
}

/** The class of the composer's square buttons: 32 px, radius 8. */
/** A conversation whose session is not made yet sends as one that waits for its first message. */
const NOT_MADE = { status: "idle", pending: [], started: false } as const

const SQUARE =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50"

/** The folder a command runs in, as the hint names it: its last part. */
const folderName = (cwd: string): string => cwd.split("/").filter(Boolean).at(-1) ?? cwd

/** The placeholder, with what the `/` sources add: "Reply to Claude · / for skills". */
const withHints = (base: string, hints: ReadonlyArray<string>): string =>
  hints.length === 0 ? base : [base, ...hints].join(" · ")

/**
 * The composer of a session: a framed box whose field grows, its buttons
 * inside on the right: Send while Claude waits, Queue and Stop while it works. Enter sends (or
 * queues), Shift+Enter goes to the line, Esc stops and gives back what was queued (or, given
 * `onEscape`, leaves the field and stops nothing). A failed send
 * gives its text back; its error shows above the box and leaves after 6 s. What I type stays per
 * session, across pages. `@` opens a list above the box: files and folders, and the `@` shortcuts
 * of plugins (`MentionMenu`). A message that starts with `!` is a command I run myself, as in
 * Claude Code: Enter runs it in my shell, in the session's folder, and its output goes to Claude.
 * Without a session yet (`session: null`, a conversation its first message makes), it sends as
 * one that waits for its first message, without `@`, `/` nor `!`: they need the session.
 */
export const Composer = ({
  session,
  textKey,
  connected,
  actions,
  inputRef,
  autoFocus = false,
  placeholder,
  id,
  onEscape,
}: {
  readonly session: Session | null
  /** Where what I type is kept: the session's id by default; required without a session. */
  readonly textKey?: string | undefined
  readonly connected: boolean
  readonly actions: ComposerActions
  readonly inputRef?: Ref<HTMLTextAreaElement>
  /** What the field says while nothing is under way, instead of the generic words. */
  readonly placeholder?: string | undefined
  /** Only while the session waits for its first message: never steals the focus otherwise. */
  readonly autoFocus?: boolean
  /** The field's id, for a surface that focuses it (a tile among others). */
  readonly id?: string | undefined
  /**
   * Escape in the field, on a surface where it means « back » (a tile on a wall): it leaves the
   * field and calls this, and stops nothing (`Stop` stays). Absent, Escape stops the turn.
   */
  readonly onEscape?: (() => void) | undefined
}) => {
  const t = useT(SessionsWebMessages)
  const sdk = useT(SdkWebMessages)
  // Where what I type is kept: the key plugins name the composer by (`data-composer`).
  const key = textKey ?? session?.id ?? ""
  const [text, setText] = useAtom(composerTextAtom(key))
  const setCaretAt = useAtomSet(composerCaretAtom(key))
  // What a plugin put here, until I type: who did, and `Undo`.
  const [inserted, setInserted] = useAtom(composerInsertedAtom(key))
  const [pending, setPending] = useState<"send" | "stop" | "run" | null>(null)
  // "Send when…" open, on what it starts with; `null`: closed.
  const [sendingWhen, setSendingWhen] = useState<SendWhenStart | null>(null)
  const [error, setError] = useState<Text | null>(null)
  const field = useRef<HTMLTextAreaElement | null>(null)
  const state = composerStateOf({ session: session ?? NOT_MADE, connected })
  const queued = session?.queued ?? []
  const paused = session !== null && isPaused(session)
  const retry = useRetryPausedTurn(session?.id)
  const empty = text.trim() === ""
  const { mentions, completions, plugins } = useSlots()
  const say = useText()
  // `@run-`: what I launch from here, on a card above the box, until I close it.
  const sessionId = session?.id ?? null
  const [mine, setMine] = useAtom(myLaunchAtom(key))
  const looks = useActionLooks()
  const looksNow = useRef(looks)
  looksNow.current = looks
  const providers = useMemo(
    () =>
      sessionId === null
        ? mentions
        : [
            {
              plugin: "core",
              value: runMentionOf({
                session: sessionId,
                text: say,
                looks: () => looksNow.current,
                onPick: (picked) => setMine({ ...picked, stamp: Date.now(), launched: null }),
              }),
            },
            {
              plugin: "core",
              value: subagentMentionOf({
                session: sessionId,
                text: say,
                looks: () => looksNow.current,
              }),
            },
            ...mentions,
          ],
    [sessionId, say, setMine, mentions],
  )
  const closeMine = () => {
    setMine(null)
    field.current?.focus()
  }
  const menu = useRef<MentionMenuHandle | null>(null)
  const commandMenu = useRef<CommandMenuHandle | null>(null)
  // The message Escape closed the `/` list on: it stays closed until the message changes.
  const [closedOn, setClosedOn] = useState<string | null>(null)
  // The command last chosen: its hint shows after the caret while the message is just it.
  const [chosen, setChosen] = useState<Completion | null>(null)
  const listId = useId()
  // Where the caret is while the field has the focus (and nothing is selected); `null` otherwise.
  const [caret, setCaret] = useState<number | null>(null)
  // The `@` word closed by Escape, by where it starts: it stays closed until another one.
  const [dismissed, setDismissed] = useState<number | null>(null)
  const [activeRow, setActiveRow] = useState<string | undefined>(undefined)
  const placeCaret = useRef<number | null>(null)
  // After `!`, a command I run myself (where the session's commands can run).
  const commands = useSessionCommands()
  const shell = commands === null || session === null ? null : composerCommandOf(text)
  const token =
    session === null || caret === null || !state.enabled || shell !== null
      ? null
      : mentionAt(text, caret)
  const mentioning = token !== null && token.start !== dismissed
  const commandQuery =
    session === null || completions.length === 0 || !state.enabled || caret === null
      ? null
      : commandQueryOf(text)
  const commanding = !mentioning && commandQuery !== null && closedOn !== text
  const ghost =
    chosen !== null && chosen.hint !== null && text === chosen.insert ? chosen.hint : null
  const listOpen = mentioning || commanding

  useEffect(() => {
    if (token === null && dismissed !== null) setDismissed(null)
  }, [token, dismissed])

  const readCaret = (node: HTMLTextAreaElement) => {
    setCaret(node.selectionStart === node.selectionEnd ? node.selectionStart : null)
    setCaretAt({ start: node.selectionStart, end: node.selectionEnd })
  }

  // On the page: a plugin may write here (`Host.composer`), and name it the current one.
  useEffect(() => {
    const node = field.current
    return node === null ? undefined : mountComposer(key, node)
  }, [key])

  // A plugin wrote here: the caret goes after what it put in.
  const insertedStamp = inserted?.stamp ?? null
  useLayoutEffect(() => {
    const node = field.current
    if (node === null || insertedStamp === null || inserted === null) return
    node.setSelectionRange(inserted.caret, inserted.caret)
    if (document.activeElement === node) setCaret(inserted.caret)
    // Once per insertion.
  }, [insertedStamp])

  // After a choice: the caret goes after what it put in.
  useLayoutEffect(() => {
    const node = field.current
    const at = placeCaret.current
    if (node === null || at === null) return
    placeCaret.current = null
    node.setSelectionRange(at, at)
    setCaret(at)
  }, [text])

  const replace = (insert: string) => {
    if (token === null) return
    const next = replaceMention(text, token, insert)
    placeCaret.current = next.caret
    setText(next.text)
  }
  const onActive = useCallback((id: string | undefined) => setActiveRow(id), [])

  // The field grows with its text.
  useLayoutEffect(() => {
    const node = field.current
    if (node === null) return
    node.style.height = "auto"
    node.style.height = `${Math.min(Math.max(node.scrollHeight, MIN_HEIGHT), MAX_HEIGHT)}px`
  }, [text])

  useEffect(() => {
    if (error === null) return
    const timer = setTimeout(() => setError(null), REFUSED_MS)
    return () => clearTimeout(timer)
  }, [error])

  /** Runs the command after `!`; given back if it could not start. */
  const run = async () => {
    if (commands === null || shell === null || shell === "" || pending !== null) return
    if (state.reason !== null || !commands.free) return
    const typed = text
    setPending("run")
    setText("")
    const failure = await commands.run(shell)
    setPending(null)
    setError(failure)
    if (failure !== null) setText((now) => (now.trim() === "" ? typed : now))
  }

  const send = async () => {
    if (shell !== null) return run()
    const message = text.trim()
    if (message === "" || pending !== null || state.reason !== null) return
    setInserted(null)
    setPending("send")
    setText("")
    const failure = await actions.send(message)
    setPending(null)
    setError(failure)
    // Given back, unless I typed something meanwhile.
    if (failure !== null) setText((now) => (now.trim() === "" ? message : now))
  }

  /** Queues my message with `when`: it leaves once that happens. Given back if it failed. */
  const sendWhen = async (when: SendWhenRequest) => {
    const message = text.trim()
    setSendingWhen(null)
    field.current?.focus()
    if (message === "" || pending !== null) return
    setInserted(null)
    setPending("send")
    setText("")
    const failure = await actions.send(message, when)
    setPending(null)
    setError(failure)
    if (failure !== null) setText((now) => (now.trim() === "" ? message : now))
  }

  /** "Send when…" may open: a session, a message written, not a command, nothing refusing it. */
  const canSendWhen = session !== null && !empty && shell === null && state.reason === null

  /** Edit of a message sent "when": out of the queue, back in the field, its condition open. */
  const editWhen = async (message: QueuedMessage) => {
    const failure = await actions.removeQueued(message.id)
    if (failure !== null) return setError(failure)
    setText((now) => putBack([message], now))
    setSendingWhen(sendWhenAgainOf(message))
  }

  /**
   * Stops the turn; what was queued comes back to the field, never sent, and takes the focus: only
   * what left the queue (one sent meanwhile is not doubled), before what I typed meanwhile.
   */
  const stop = async () => {
    if (pending !== null) return
    setPending("stop")
    // What waits for something to happen stays: Stop is about this turn.
    const taken = await takeQueued(
      queued.filter((message) => !isConditional(message)),
      actions.removeQueued,
    )
    const failure = await actions.stop()
    setPending(null)
    setError(failure)
    if (taken.length > 0) {
      setText((now) => putBack(taken, now))
      field.current?.focus()
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    // ⌘⇧↵ / Ctrl⇧↵: "Send when…", before every other use of Enter.
    if (event.key === "Enter" && event.shiftKey && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      if (canSendWhen) setSendingWhen(SEND_WHEN_DEFAULTS)
      return
    }
    if (mentioning && menu.current?.onKey(event)) {
      event.preventDefault()
      return
    }
    if (commanding && commandMenu.current?.onKey(event)) {
      event.preventDefault()
      return
    }
    if (paused && event.key === "Enter" && event.altKey && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      // "Try now" from the keyboard: why it did not go shows above the box.
      void retry().then(setError)
      return
    }
    if (event.key === "Enter" && !event.shiftKey && !event.altKey) {
      event.preventDefault()
      void send()
    }
    if (event.key === "Escape" && onEscape !== undefined) {
      event.preventDefault()
      field.current?.blur()
      onEscape()
      return
    }
    if (event.key === "Escape" && state.stoppable) {
      event.preventDefault()
      void stop()
    }
  }

  const setRefs = (node: HTMLTextAreaElement | null) => {
    field.current = node
    if (typeof inputRef === "function") inputRef(node)
    else if (inputRef !== undefined && inputRef !== null) {
      ;(inputRef as { current: HTMLTextAreaElement | null }).current = node
    }
  }

  return (
    <form
      // The conversation's column, whatever the width: with the Activity hidden, it stays under it.
      className="flex shrink-0 flex-col gap-2 border-t border-subtle px-4 py-3 *:mx-auto *:w-full *:max-w-3xl"
      onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}
    >
      {session === null ? null : <ResultsChip session={session} />}
      {session === null || mine === null ? null : (
        <MyLaunch
          key={mine.stamp}
          session={session.id}
          launch={mine}
          onLaunched={(runs) => {
            setMine({ ...mine, launched: runs })
            field.current?.focus()
          }}
          onClose={closeMine}
        />
      )}
      {queued.length === 0 ? null : (
        <QueueRows
          queued={queued}
          paused={paused}
          kept={session?.queueKept === true}
          failed={session?.status === "failed"}
          actions={actions}
          onError={setError}
          onEditWhen={(message) => void editWhen(message)}
        />
      )}
      {error === null ? null : (
        <p role="alert" className="px-1 text-small text-danger">
          <TextView text={error} />
        </p>
      )}
      {inserted === null ? null : (
        <p className="flex items-center gap-2 px-1 text-small text-secondary">
          <span className="min-w-0 truncate">
            {sdk("insertedBy", {
              plugin: plugins.find((one) => one.id === inserted.plugin)?.name ?? inserted.plugin,
            })}
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setText(inserted.before)
              setInserted(null)
              field.current?.focus()
            }}
          >
            {t("undoInsert")}
          </Button>
        </p>
      )}
      <div className="relative flex items-end gap-2 rounded-xl border border-default bg-raised p-2 transition-[border-color,box-shadow] focus-within:border-focus focus-within:ring-2 focus-within:ring-focus/20">
        {commanding && session !== null ? (
          <CommandMenu
            ref={commandMenu}
            session={session}
            text={text}
            query={commandQuery}
            sources={completions}
            listId={listId}
            onChoose={(item) => {
              placeCaret.current = item.insert.length
              setChosen(item)
              setText(item.insert)
            }}
            onClose={() => setClosedOn(text)}
            onActive={onActive}
          />
        ) : null}
        {sendingWhen !== null && session !== null ? (
          <SendWhen
            session={session}
            start={sendingWhen}
            onQueue={(when) => void sendWhen(when)}
            onClose={() => {
              setSendingWhen(null)
              field.current?.focus()
            }}
          />
        ) : null}
        {mentioning && session !== null ? (
          <MentionMenu
            ref={menu}
            session={session}
            token={token}
            providers={providers}
            listId={listId}
            onReplace={replace}
            onClose={() => setDismissed(token.start)}
            onError={setError}
            onActive={onActive}
          />
        ) : null}
        {shell === null ? null : (
          <span className="mb-2 flex shrink-0 items-center gap-1 self-end rounded-md bg-selected px-1.5 py-0.5 text-caption font-medium text-accent">
            <SquareTerminal aria-hidden className="size-3.5" />
            {t("shellComposerMode")}
          </span>
        )}
        <div className="relative flex min-w-0 flex-1">
          {ghost === null ? null : (
            <div
              aria-hidden
              data-testid="composer-hint"
              className="pointer-events-none absolute inset-0 overflow-hidden px-1.5 py-2.5 text-body break-words whitespace-pre-wrap"
            >
              <span className="invisible">{text}</span>
              <span className="text-tertiary">{ghost}</span>
            </div>
          )}
          <textarea
            ref={setRefs}
            aria-label={t("message")}
            aria-autocomplete="list"
            aria-controls={listOpen ? listId : undefined}
            aria-activedescendant={listOpen ? activeRow : undefined}
            placeholder={withHints(
              placeholder !== undefined &&
                (state.placeholder === "placeholderFirst" ||
                  state.placeholder === "placeholderIdle")
                ? placeholder
                : t(state.placeholder),
              state.enabled && session !== null
                ? [
                    ...completions.map((source) => say(source.value.hint)),
                    ...(commands === null ? [] : [t("shellPlaceholderHint", { prefix: "!" })]),
                  ]
                : [],
            )}
            value={text}
            disabled={!state.enabled}
            // biome-ignore lint/a11y/noAutofocus: only for a session that waits for its first message.
            autoFocus={autoFocus}
            id={id}
            data-composer={key}
            rows={1}
            onFocus={() => composerFocused(key)}
            onChange={(event) => {
              setText(event.target.value)
              readCaret(event.target)
              // My first key in it: what a plugin put there is mine now.
              if (inserted !== null) setInserted(null)
            }}
            onSelect={(event) => readCaret(event.currentTarget)}
            onBlur={(event) => {
              setCaret(null)
              // Where the caret was is kept: what a plugin inserts goes there.
              const node = event.currentTarget
              setCaretAt({ start: node.selectionStart, end: node.selectionEnd })
            }}
            onKeyDown={onKeyDown}
            style={{ minHeight: MIN_HEIGHT, maxHeight: MAX_HEIGHT }}
            className="relative block min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-body text-primary outline-hidden placeholder:text-tertiary disabled:cursor-not-allowed"
          />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {session === null || shell !== null ? null : (
            <Tooltip
              content={empty ? t("sendWhenEmpty") : t("sendWhen")}
              shortcut={canSendWhen ? "Mod+Shift+Enter" : undefined}
            >
              <button
                type="button"
                aria-label={t("sendWhen")}
                aria-disabled={!canSendWhen || undefined}
                aria-expanded={sendingWhen !== null}
                onClick={() => {
                  if (canSendWhen) setSendingWhen(sendingWhen === null ? SEND_WHEN_DEFAULTS : null)
                }}
                className={`${SQUARE} text-secondary hover:bg-hover hover:text-primary aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent`}
              >
                <AlarmClock aria-hidden className="size-4" />
              </button>
            </Tooltip>
          )}
          {shell === null || commands === null ? null : (
            <Tooltip
              content={
                state.reason !== null
                  ? t(state.reason)
                  : !commands.free
                    ? t("shellRunning")
                    : shell === ""
                      ? t("shellComposerEmpty")
                      : t("shellComposerRun")
              }
              shortcut={
                state.reason === null && commands.free && shell !== "" ? "Enter" : undefined
              }
            >
              <button
                type="submit"
                aria-label={t("shellComposerRun")}
                aria-disabled={shell === "" || !commands.free || state.reason !== null || undefined}
                aria-busy={pending === "run" || undefined}
                className={`${SQUARE} bg-primary text-primary-fg hover:bg-primary-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-primary`}
              >
                <Play aria-hidden className="size-4" />
              </button>
            </Tooltip>
          )}
          {shell !== null ? null : state.stoppable && !empty ? (
            <Tooltip content={t("queueHint")} shortcut="Enter">
              <button
                type="submit"
                aria-label={t("queue")}
                disabled={state.reason !== null}
                className={`${SQUARE} bg-primary text-primary-fg hover:bg-primary-hover`}
              >
                <ListPlus aria-hidden className="size-4" />
              </button>
            </Tooltip>
          ) : null}
          {state.stoppable ? (
            <Tooltip content={t("stop")} shortcut="Escape">
              <button
                type="button"
                aria-label={t("stop")}
                aria-busy={pending === "stop" || undefined}
                onClick={() => void stop()}
                className={`${SQUARE} bg-(--daive-text-primary) text-inverse hover:opacity-85`}
              >
                <Square aria-hidden className="size-3.5 fill-current" />
              </button>
            </Tooltip>
          ) : shell !== null ? null : (
            <Tooltip
              content={state.reason === null ? t("send") : t(state.reason)}
              shortcut={state.reason === null ? "Enter" : undefined}
            >
              <button
                type="submit"
                aria-label={t("send")}
                aria-disabled={empty || state.reason !== null || undefined}
                aria-busy={pending === "send" || undefined}
                className={`${SQUARE} bg-primary text-primary-fg hover:bg-primary-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-primary`}
              >
                <ArrowUp aria-hidden className="size-4" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>
      {state.reason === null ? null : (
        <p className="px-1 text-small text-secondary">{t(state.reason)}</p>
      )}
      {shell === null || session === null || state.reason !== null ? null : (
        <p className="flex items-center gap-1.5 px-1 text-small text-secondary">
          <SquareTerminal aria-hidden className="size-3.5 shrink-0 text-accent" />
          {shell === ""
            ? t("shellComposerEmpty")
            : t("shellComposerHint", { folder: folderName(session.cwd) })}
        </p>
      )}
    </form>
  )
}
