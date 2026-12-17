import { useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { RotateCcw, Sparkles, X } from "lucide-react"
import { useCallback, useEffect, useRef } from "react"
import type { Session, Text } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { IconButton, SkeletonText } from "../ui/index.ts"
import { failureTextOf } from "./client.ts"
import { SessionConversation } from "./host.tsx"
import { SdkWebMessages } from "./messages.ts"
import { heldSessionsAtom } from "./sessions.ts"

/** Where an author's conversation stands: shown or not, its session, what to type first. */
export interface AuthorState {
  readonly open: boolean
  readonly session: string | null
  readonly prefill?: { readonly text: string; readonly key: number }
  /**
   * Without a session: the next one is a new one, made by the first message ("New conversation",
   * or none of the author's still held); otherwise the latest held is taken up.
   */
  readonly fresh?: boolean
}

export interface AuthorPanelProps {
  readonly state: AuthorState
  readonly setState: (update: (previous: AuthorState) => AuthorState) => void
  /**
   * Opens the author's session: the latest still held, or a new one when `fresh`. Called with the
   * first message I send, never before (with `fresh`: what I see is a new conversation).
   */
  readonly start: (fresh: boolean) => Promise<Exit.Exit<{ readonly session: string }, unknown>>
  /**
   * The author's sessions about what the panel is for: the latest still held is shown when the
   * panel opens. Without it, the panel opens on a new conversation.
   */
  readonly pickable?: ((session: Session) => boolean) | undefined
  /**
   * What the conversation is about, when the plugin keeps a panel per thing (a form): what I type
   * before the first message is kept per scope. One for the plugin without it.
   */
  readonly scope?: string | undefined
  /** The panel's title and its line below, in the plugin's words. */
  readonly title: string
  readonly subtitle: string
  /** What the conversation says before the first message, its suggestions and its placeholder. */
  readonly intro: string
  readonly suggestions: ReadonlyArray<string>
  readonly placeholder: string
  /** Said when the session cannot be made and the server says nothing of its own. */
  readonly failed: Text
  readonly testId: string
  /**
   * `sheet`: beside a list, a sheet over it below 1280 px that Escape closes (a list of agents);
   * `docked`: a fixed column on the right of an editor.
   */
  readonly layout?: "sheet" | "docked"
}

/**
 * "Create with Claude": a conversation with Claude that reads the documents of a kind and proposes
 * one; it never writes a file, I save. Opening it makes nothing: it shows the latest of its
 * sessions still held (`pickable`), or an empty conversation whose first message makes the
 * session. That session stays while I am elsewhere, until "New conversation".
 */
export const AuthorPanel = (props: AuthorPanelProps) => {
  const { state, setState, start: open, pickable, failed, layout = "sheet" } = props
  const t = useT(SdkWebMessages)
  const sessions = useAtomValue(heldSessionsAtom)
  const fresh = state.fresh === true

  // Not looked for yet: the latest held, once the list is known; else a new conversation.
  const known = AsyncResult.isSuccess(sessions) || AsyncResult.isFailure(sessions)
  useEffect(() => {
    if (!state.open || state.session !== null || fresh || (pickable !== undefined && !known)) return
    const latest =
      pickable !== undefined && AsyncResult.isSuccess(sessions)
        ? sessions.value.filter(pickable).toSorted((a, b) => b.updatedAt - a.updatedAt)[0]
        : undefined
    setState((previous) =>
      previous.session !== null || previous.fresh === true
        ? previous
        : latest === undefined
          ? { ...previous, fresh: true }
          : { ...previous, session: latest.id },
    )
  }, [state.open, state.session, fresh, pickable, known, sessions, setState])

  const create = useCallback(async () => {
    const exit = await open(true)
    return Exit.isSuccess(exit)
      ? { session: exit.value.session }
      : { failure: failureTextOf(exit) ?? failed }
  }, [open, failed])
  // Its first message is in: the prepared words were used, the conversation is that session's.
  const onCreated = useCallback(
    (session: string) => setState((previous) => ({ open: previous.open, session })),
    [setState],
  )

  // Opened, the panel takes the focus: its composer once it shows (a session's, or the first
  // message's of a new conversation). As a sheet over the list, a click on "Create with Claude"
  // must show it at once.
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!state.open) return
    const frame = requestAnimationFrame(() => {
      const area = panel.current?.querySelector<HTMLTextAreaElement>("textarea")
      if (area !== null && area !== undefined) area.focus({ preventScroll: true })
      else panel.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [state.open, state.session, fresh])

  if (!state.open) return null

  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label={props.title}
      data-testid={props.testId}
      {...(layout === "sheet"
        ? {
            onKeyDown: (event) => {
              if (event.key === "Escape" && !event.defaultPrevented && window.innerWidth < 1280)
                setState((previous) => ({ ...previous, open: false }))
            },
            // From 1280 px, beside the list: as tall as the page's frame minus its header and the
            // page's padding (2rem above, 3rem below; 1px for the rounding of both heights), stuck
            // where it starts under the header, so the page never scrolls for it. Wide, it
            // is 36rem, but never more than 2/5 of the row: the list keeps its room at 1280 px.
            className:
              "fixed inset-y-3 right-3 z-30 flex w-[min(42rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-default bg-raised shadow-lg outline-hidden xl:sticky xl:inset-auto xl:top-[calc(var(--page-header-height,0px)+2rem)] xl:z-auto xl:h-[calc(var(--page-frame-height,100dvh)-var(--page-header-height,0px)-5rem-1px)] xl:min-h-[28rem] xl:w-[clamp(24rem,40%,36rem)] xl:shrink-0 xl:shadow-xs",
          }
        : {
            className:
              "flex w-[clamp(400px,40%,600px)] shrink-0 flex-col overflow-hidden border-l border-subtle bg-raised outline-hidden",
          })}
    >
      <header className="flex items-center gap-3 border-b border-subtle px-4 py-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-fg">
          <Sparkles aria-hidden className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-body font-semibold text-primary">{props.title}</h2>
          <p className="truncate text-small text-secondary">{props.subtitle}</p>
        </div>
        <IconButton
          icon={RotateCcw}
          label={t("author.newConversation")}
          variant="ghost"
          size="sm"
          onClick={() =>
            setState((previous) => ({ open: previous.open, session: null, fresh: true }))
          }
        />
        <IconButton
          icon={X}
          label={t("author.close")}
          variant="ghost"
          size="sm"
          onClick={() => setState((previous) => ({ ...previous, open: false }))}
        />
      </header>
      {state.session !== null || fresh ? (
        <SessionConversation
          key={state.session ?? "new"}
          session={
            state.session ?? {
              key: `author:${props.testId}:${props.scope ?? ""}`,
              create,
              onCreated,
            }
          }
          options
          intro={props.intro}
          suggestions={props.suggestions}
          placeholder={props.placeholder}
          {...(state.prefill === undefined ? {} : { prefill: state.prefill })}
        />
      ) : (
        <div className="flex flex-col gap-3 p-4" role="status" aria-label={t("author.starting")}>
          <SkeletonText lines={3} />
        </div>
      )}
    </aside>
  )
}
