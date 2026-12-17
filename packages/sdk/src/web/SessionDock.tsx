import { useAtom, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  ChevronsLeft,
  ChevronsRight,
  ExternalLink,
  MessagesSquare,
  RotateCcw,
  Sparkles,
} from "lucide-react"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import type { Session, SessionStatus, Text } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import {
  IconButton,
  Select,
  type SelectOption,
  SkeletonText,
  SplitPane,
  StatusDot,
} from "../ui/index.ts"
import { failureTextOf } from "./client.ts"
import { SessionConversation } from "./host.tsx"
import { SdkWebMessages } from "./messages.ts"
import { hrefOf } from "./router.tsx"
import { heldSessionsAtom } from "./sessions.ts"

/**
 * Which session a dock shows. Without one, `fresh` tells whether it was looked for: `false`, the
 * latest of the scope still held is taken up once the list of sessions is known; `true`, none is
 * ("New conversation", or none held) and the first message makes a new one.
 */
interface DockState {
  readonly session: string | null
  readonly fresh: boolean
}

const NONE: DockState = { session: null, fresh: false }

/**
 * The state of a dock by what it is tied to, kept alive: leaving the page and coming back finds
 * the same conversation, not the latest one again.
 */
const dockStateAtom = Atom.family((_key: string) => Atom.make<DockState>(NONE).pipe(Atom.keepAlive))

const FOLDED = 40
const storageKeyOf = (id: string) => `daive.dock.${id}`

const readFolded = (id: string): boolean => {
  try {
    return (
      typeof localStorage !== "undefined" && localStorage.getItem(storageKeyOf(id)) === "folded"
    )
  } catch {
    return false
  }
}

const writeFolded = (id: string, folded: boolean): void => {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(storageKeyOf(id), folded ? "folded" : "open")
    }
  } catch {
    // Storage refused: the dock stays as it is for this page.
  }
}

const TONES: Readonly<Record<SessionStatus, "neutral" | "working" | "waiting" | "danger">> = {
  idle: "neutral",
  running: "working",
  waiting: "waiting",
  failed: "danger",
  interrupted: "danger",
}

export interface SessionDockProps {
  /** Where its width and its fold are kept on this machine (`daive.split.dock.<id>`, `daive.dock.<id>`). */
  readonly id: string
  /**
   * What the dock's session is tied to (a folder, an agent's name): another one has its own
   * conversation, a page that comes back to the same finds its own again.
   */
  readonly scope: string
  /** The surface the dock sits beside: the editor, a form. It is never remounted by the dock. */
  readonly children: ReactNode
  /** The dock's title and the line below it, in the plugin's words. */
  readonly title: string
  readonly subtitle?: string | undefined
  /**
   * Opens the session: the latest of the scope still held, or a new one when `fresh`. Called with
   * the first message I send, never before: until then the dock shows the conversation's intro
   * and its composer, and no session exists (the dock calls it with `fresh`: what I see is new).
   */
  readonly start: (fresh: boolean) => Promise<Exit.Exit<{ readonly session: string }, unknown>>
  /**
   * The sessions of the scope: the latest one still held is shown when the dock opens (without it,
   * none is, and the dock starts empty), and the others are in a menu under the title. Without
   * it, no menu.
   */
  readonly pickable?: ((session: Session) => boolean) | undefined
  /** What the conversation says before the first message, its suggestions and its placeholder. */
  readonly intro: string
  readonly suggestions: ReadonlyArray<string>
  readonly placeholder: string
  /** Said when the session cannot be made and the server says nothing of its own. */
  readonly failed: Text
  readonly testId: string
  /** An answer of Claude ended: what it may have changed is read again. */
  readonly onTurnEnded?: (() => void) | undefined
  /** Its first width in px; 420 by default. The person's own width is kept. */
  readonly defaultWidth?: number | undefined
  /** The width the surface keeps at the least, in px; 360 by default. */
  readonly minMain?: number | undefined
  /**
   * Unfolds the dock when it is mounted, or when it turns true ("Edit with Claude" from a list):
   * the person asked for the conversation, whatever fold was remembered.
   */
  readonly forceOpen?: boolean | undefined
  /** Above the conversation, under the header: what the session works on (a draft's folder). */
  readonly context?: ReactNode
  readonly className?: string | undefined
  /**
   * Put in the composer each time `key` changes ("Edit with Claude"), the dock unfolded if it was
   * folded: a request prepared for me to read and send.
   */
  readonly prefill?: { readonly text: string; readonly key: number } | undefined
}

/**
 * A Daive session docked on the right of a surface (an editor, a form): the conversation tied to
 * what the surface shows, resizable with a handle, folded to a rail, remembered. The surface is
 * the page's own; the session is a normal one, with a menu of the others of its scope and a link
 * to open it in full. It shows the latest of its scope still held; with none, an empty
 * conversation whose first message makes the session (`start`): opening the dock makes nothing.
 * One component for every plugin that docks a session.
 */
export const SessionDock = (props: SessionDockProps) => {
  const { id, scope, start: open, pickable, failed } = props
  const t = useT(SdkWebMessages)
  const key = `${id}:${scope}`
  const [state, setState] = useAtom(dockStateAtom(key))
  const [folded, setFolded] = useState(() => props.forceOpen !== true && readFolded(id))
  const sessions = useAtomValue(heldSessionsAtom)
  // The prefill an empty conversation already put in its composer: not put again in its session.
  const [prefilled, setPrefilled] = useState<number | null>(null)

  const fold = (next: boolean) => {
    setFolded(next)
    writeFolded(id, next)
  }

  // Not looked for yet: the latest of the scope still held, once the list is known; else none.
  const known = AsyncResult.isSuccess(sessions) || AsyncResult.isFailure(sessions)
  useEffect(() => {
    if (state.session !== null || state.fresh || (pickable !== undefined && !known)) return
    const latest =
      pickable !== undefined && AsyncResult.isSuccess(sessions)
        ? sessions.value.filter(pickable).toSorted((a, b) => b.updatedAt - a.updatedAt)[0]
        : undefined
    setState(
      latest === undefined ? { session: null, fresh: true } : { session: latest.id, fresh: false },
    )
  }, [state, pickable, known, sessions, setState])

  const create = useCallback(async () => {
    const exit = await open(true)
    return Exit.isSuccess(exit)
      ? { session: exit.value.session }
      : { failure: failureTextOf(exit) ?? failed }
  }, [open, failed])
  const prefillKey = props.prefill?.key
  const onCreated = useCallback(
    (session: string) => {
      setPrefilled(prefillKey ?? null)
      setState({ session, fresh: false })
    },
    [prefillKey, setState],
  )

  // A request prepared for me: the dock opens to show it in its composer.
  useEffect(() => {
    if (prefillKey === undefined) return
    setFolded(false)
    writeFolded(id, false)
  }, [prefillKey, id])

  // Asked for: shown, and remembered so, as a click on the rail would.
  useEffect(() => {
    if (props.forceOpen === true) {
      setFolded(false)
      writeFolded(id, false)
    }
  }, [props.forceOpen, id])

  const others: ReadonlyArray<Session> =
    pickable === undefined || !AsyncResult.isSuccess(sessions)
      ? []
      : sessions.value.filter(pickable).toSorted((a, b) => b.updatedAt - a.updatedAt)
  const options: ReadonlyArray<SelectOption<string>> = others.map((one) => ({
    value: one.id,
    label: (
      <span className="flex min-w-0 items-center gap-2">
        <StatusDot tone={TONES[one.status]} pulse={one.status === "running"} label="" />
        <span className="truncate">{one.title}</span>
      </span>
    ),
    description:
      one.lastWords === null
        ? t(`dock.status.${one.status}`)
        : `${t(`dock.status.${one.status}`)} · ${one.lastWords}`,
  }))

  const dock = folded ? (
    <div className="flex h-full flex-col items-center gap-2 border-l border-subtle bg-raised py-2">
      <IconButton
        icon={ChevronsLeft}
        label={t("dock.unfold", { title: props.title })}
        variant="ghost"
        size="sm"
        onClick={() => fold(false)}
      />
      <MessagesSquare aria-hidden className="size-4 text-secondary" />
    </div>
  ) : (
    <aside
      aria-label={props.title}
      data-testid={props.testId}
      className="flex h-full min-w-0 flex-col border-l border-subtle bg-raised outline-hidden"
    >
      <header className="flex flex-col gap-2 border-b border-subtle px-3 py-2.5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-fg">
            <Sparkles aria-hidden className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-body font-semibold text-primary">{props.title}</h2>
            {props.subtitle === undefined ? null : (
              <p className="truncate text-small text-secondary">{props.subtitle}</p>
            )}
          </div>
          <IconButton
            icon={RotateCcw}
            label={t("author.newConversation")}
            variant="ghost"
            size="sm"
            onClick={() => setState({ session: null, fresh: true })}
          />
          {state.session === null ? null : (
            <IconButton
              icon={ExternalLink}
              label={t("dock.openFull")}
              variant="ghost"
              size="sm"
              href={hrefOf(`/sessions/${state.session}`)}
            />
          )}
          <IconButton
            icon={ChevronsRight}
            label={t("dock.fold", { title: props.title })}
            variant="ghost"
            size="sm"
            onClick={() => fold(true)}
          />
        </div>
        {options.some((one) => one.value !== state.session) ? (
          <Select
            size="sm"
            aria-label={t("dock.sessions")}
            value={options.some((one) => one.value === state.session) ? state.session : null}
            placeholder={t("dock.sessions")}
            options={options}
            onChange={(session) => setState({ session, fresh: false })}
          />
        ) : null}
      </header>
      {props.context === undefined ? null : (
        <div className="border-b border-subtle bg-sunken/60 px-3 py-1.5">{props.context}</div>
      )}
      {state.session !== null || state.fresh ? (
        <SessionConversation
          key={state.session ?? "new"}
          session={state.session ?? { key, create, onCreated }}
          options
          intro={props.intro}
          suggestions={props.suggestions}
          placeholder={props.placeholder}
          {...(props.prefill === undefined || props.prefill.key === prefilled
            ? {}
            : { prefill: props.prefill })}
          {...(props.onTurnEnded === undefined ? {} : { onTurnEnded: props.onTurnEnded })}
        />
      ) : (
        <div className="flex flex-col gap-3 p-4" role="status" aria-label={t("author.starting")}>
          <SkeletonText lines={3} />
        </div>
      )}
    </aside>
  )

  return (
    <SplitPane
      id={`dock.${id}`}
      className={props.className ?? "h-full"}
      panes={[
        {
          id: "main",
          min: props.minMain ?? 360,
          default: "fill",
          children: <div className="flex h-full min-w-0 flex-col">{props.children}</div>,
        },
        {
          id: "dock",
          label: props.title,
          min: 320,
          max: 760,
          default: props.defaultWidth ?? 420,
          collapsed: folded ? FOLDED : undefined,
          children: dock,
        },
      ]}
    />
  )
}
