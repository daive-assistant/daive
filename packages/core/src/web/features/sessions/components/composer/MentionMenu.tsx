import type { PathCompletion, Session, Text } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Kbd, Skeleton, Spinner } from "@daive/sdk/ui"
import {
  type Contributed,
  type IconComponent,
  type MentionContext,
  type MentionItem,
  useHost,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { FileText, Folder } from "lucide-react"
import {
  type KeyboardEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react"
import { sessionTargetsAtom } from "../../../runs/index.ts"
import { sessionPathsAtom, sessionPathsKey } from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import {
  type MentionToken,
  mentionTargetsOf,
  modeOf,
  pathMention,
} from "../../model/mentionModel.ts"
import { type CoreMentionProvider, isDisabledItem } from "./runMention.ts"

/** What the composer asks of the list while it shows. */
export interface MentionMenuHandle {
  /** A key of the field: `true` when the list took it (arrows, Enter, Tab, Escape). */
  readonly onKey: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean
}

/** One row of the list, whatever gave it. */
interface Row {
  readonly key: string
  readonly icon: IconComponent
  readonly title: string
  readonly meta?: string | undefined
  /** Read by a screen reader before its title: what a path is. */
  readonly kind?: string | undefined
  /** A path or a prefix, as typed: in the code font. */
  readonly mono?: boolean
  /** Shown, never taken: Enter and a click do nothing (a subagent Claude Code shadows). */
  readonly disabled?: boolean
  readonly choose: () => void
}

type Rows = AsyncResult.AsyncResult<ReadonlyArray<Row>, unknown>

/** The query read after this pause in typing: one read per word, not per letter. */
const SETTLE_MS = 80

const useSettled = (value: string): string => {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [value])
  return settled
}

const NO_ITEMS = Atom.make(AsyncResult.success<ReadonlyArray<MentionItem>>([]))
const NO_PATHS = Atom.make(AsyncResult.success<ReadonlyArray<PathCompletion>>([]))

/**
 * What `@` offers in a session's composer, above the field: the `@`
 * shortcuts of plugins whose prefix starts like the word, then the files and folders it
 * completes; once a shortcut's prefix is typed, that shortcut's items. The field keeps the focus;
 * the arrows move, Enter or Tab takes, Escape closes.
 */
export const MentionMenu = ({
  session,
  token,
  providers,
  listId,
  onReplace,
  onClose,
  onError,
  onActive,
  ref,
}: {
  readonly session: Session
  readonly token: MentionToken
  /** The core's own first (`@run-`, `@agent-`), then the plugins'. */
  readonly providers: ReadonlyArray<Contributed<CoreMentionProvider>>
  /** The id of the list, which the field names in `aria-controls`. */
  readonly listId: string
  /** Puts `insert` in place of the `@` word. */
  readonly onReplace: (insert: string) => void
  readonly onClose: () => void
  readonly onError: (text: Text) => void
  /** The id of the active row, for the field's `aria-activedescendant`. */
  readonly onActive: (id: string | undefined) => void
  readonly ref?: Ref<MentionMenuHandle>
}) => {
  const t = useT(SessionsWebMessages)
  const text = useText()
  const host = useHost()
  const shortcuts = useMemo(
    () => providers.map((contributed) => ({ prefix: contributed.value.prefix, contributed })),
    [providers],
  )
  const mode = modeOf(token.query, shortcuts)
  const query = useSettled(mode.query)
  const provider = mode._tag === "Shortcut" ? mode.provider.contributed.value : null

  // One atom per settled query: the previous one is unmounted, which interrupts its read.
  const itemsAtom = useMemo(() => {
    if (provider === null) return NO_ITEMS
    try {
      return provider.search(query)
    } catch {
      return Atom.make(AsyncResult.fail<unknown>("search"))
    }
  }, [provider, query])
  const items = useAtomValue(itemsAtom)
  const paths = useAtomValue(
    mode._tag === "Paths" ? sessionPathsAtom(sessionPathsKey(session.id, query)) : NO_PATHS,
  )

  // What the session works on: its run's targets once read (none when the server does not
  // follow them; a guessed link is not one), then its worktree and its workspace.
  const worksOn = useAtomValue(sessionTargetsAtom(session.id))
  const targets = mentionTargetsOf(
    session,
    AsyncResult.isSuccess(worksOn)
      ? worksOn.value.filter((one) => one.certainty !== "guessed").map((one) => one.target.ref)
      : AsyncResult.isFailure(worksOn)
        ? []
        : null,
  )
  const context = (): MentionContext => ({ session, host, targets })
  // The labels of what the session works on, for the title of a shortcut of the core.
  const worksOnLabels = AsyncResult.isSuccess(worksOn)
    ? worksOn.value.filter((one) => one.certainty !== "guessed").map((one) => one.target.label)
    : []

  const shortcutRows: ReadonlyArray<Row> =
    mode._tag === "Paths" && !mode.query.includes("/")
      ? mode.shortcuts.map(({ prefix, contributed }) => ({
          key: `shortcut:${contributed.value.id}`,
          icon: contributed.value.icon,
          title: `@${prefix}`,
          meta: text(contributed.value.label),
          mono: true,
          choose: () => onReplace(`@${prefix}`),
        }))
      : []

  const found: Rows =
    mode._tag === "Shortcut"
      ? AsyncResult.map(items, (list) =>
          list.map(
            (item): Row => ({
              key: `item:${item.key}`,
              icon: item.icon ?? mode.provider.contributed.value.icon,
              title: typeof item.title === "string" ? item.title : text(item.title),
              meta:
                item.meta === undefined
                  ? undefined
                  : typeof item.meta === "string"
                    ? item.meta
                    : text(item.meta),
              disabled: isDisabledItem(item),
              choose: () => {
                if (isDisabledItem(item)) return
                onReplace(item.insert ?? "")
                if (item.run === undefined) return
                try {
                  item.run(context())
                } catch {
                  onError(SessionsWebMessages.text("mentionRunFailed"))
                }
              },
            }),
          ),
        )
      : AsyncResult.map(paths, (list) =>
          list.map(
            (completion): Row => ({
              key: `path:${completion.path}`,
              icon: completion.kind === "folder" ? Folder : FileText,
              title: completion.kind === "folder" ? `${completion.path}/` : completion.path,
              kind: t(completion.kind === "folder" ? "mentionFolder" : "mentionFile"),
              mono: true,
              choose: () => onReplace(pathMention(completion)),
            }),
          ),
        )

  // While the next query is read, the rows of the last one stay (no flicker letter by letter).
  const last = useRef<ReadonlyArray<Row>>([])
  const settled = AsyncResult.isSuccess(found) && query === mode.query
  if (AsyncResult.isSuccess(found)) last.current = found.value
  const rows = [...shortcutRows, ...(AsyncResult.isSuccess(found) ? found.value : last.current)]
  const searching = !settled && !AsyncResult.isFailure(found)

  const [active, setActive] = useState(0)
  const at = rows.length === 0 ? -1 : Math.min(active, rows.length - 1)
  const rowId = (index: number) => `${listId}-${index}`
  useEffect(() => setActive(0), [mode._tag, mode.query])
  useEffect(() => onActive(at === -1 ? undefined : rowId(at)), [at, onActive, listId])
  useEffect(() => () => onActive(undefined), [onActive])
  // The active row stays in sight.
  useEffect(() => {
    if (at !== -1) document.getElementById(rowId(at))?.scrollIntoView({ block: "nearest" })
  })

  useImperativeHandle(ref, () => ({
    onKey: (event) => {
      if (event.key === "Escape") {
        onClose()
        return true
      }
      if (rows.length === 0) return false
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const step = event.key === "ArrowDown" ? 1 : -1
        setActive((at + step + rows.length) % rows.length)
        return true
      }
      if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
        const row = rows[at]
        if (row?.disabled !== true) row?.choose()
        return true
      }
      return false
    },
  }))

  const heading =
    mode._tag === "Shortcut"
      ? text(
          provider?.heading?.({ session, worksOn: worksOnLabels }) ??
            mode.provider.contributed.value.label,
        )
      : t("mentionPaths")
  // A shortcut read from the server stands its rows with a skeleton while it reads them.
  const skeleton = provider?.skeleton === true && searching && rows.length === 0
  // What a shortcut of the core says of its rows once read ("No action yet.").
  const notice =
    provider?.notice !== undefined && settled && AsyncResult.isSuccess(items)
      ? provider.notice(query, items.value)
      : null
  const status = AsyncResult.isFailure(found)
    ? provider?.failed === undefined
      ? t("mentionFailed")
      : text(provider.failed)
    : skeleton
      ? null
      : searching && rows.length === 0
        ? t("mentionSearching")
        : notice !== null
          ? text(notice)
          : rows.length === 0
            ? t(mode._tag === "Shortcut" ? "mentionNoItem" : "mentionNoPath")
            : null

  return (
    <div className="absolute inset-x-0 bottom-full z-20 mb-2 flex max-h-72 flex-col overflow-hidden rounded-xl border border-field-line bg-overlay text-primary shadow-md">
      <div className="flex items-center justify-between gap-2 border-b border-subtle px-3 py-1.5 text-small text-secondary">
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {heading}
          {searching && rows.length > 0 ? <Spinner size={14} /> : null}
        </span>
        <span className="hidden shrink-0 items-center gap-1 text-tertiary sm:flex">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          {t("mentionHint")} · <Kbd>↵</Kbd>
          {t("mentionTake")} · <Kbd>Esc</Kbd>
          {t("mentionClose")}
        </span>
      </div>
      {skeleton ? (
        <div aria-busy className="flex flex-col gap-2 px-3 py-2.5">
          <Skeleton className="h-4 w-3/5" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-2/5" />
        </div>
      ) : null}
      {status === null ? null : (
        <p role="status" className="px-3 py-2.5 text-small text-secondary">
          {status}
        </p>
      )}
      {rows.length === 0 ? null : (
        <div
          id={listId}
          role="listbox"
          aria-label={t("mentionList")}
          className="flex flex-col gap-px overflow-y-auto p-1"
        >
          {rows.map((row, index) => {
            const Icon = row.icon
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the field's (aria-activedescendant).
              <div
                key={row.key}
                id={rowId(index)}
                role="option"
                tabIndex={-1}
                aria-selected={index === at}
                aria-disabled={row.disabled === true ? true : undefined}
                data-highlighted={index === at ? "" : undefined}
                // The field keeps the focus: a click on a row must not take it.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => index !== at && setActive(index)}
                onClick={() => row.choose()}
                className={
                  row.disabled === true
                    ? "flex min-h-8 cursor-default items-center gap-2 rounded-lg px-2.5 py-1.5 text-body text-tertiary select-none data-highlighted:bg-hover"
                    : "flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-body select-none data-highlighted:bg-hover"
                }
              >
                <Icon aria-hidden className="size-4 shrink-0 text-secondary" />
                {row.kind === undefined ? null : <span className="sr-only">{row.kind} </span>}
                <span
                  className={
                    row.mono === true
                      ? "min-w-0 shrink truncate font-mono text-small"
                      : "min-w-0 shrink truncate"
                  }
                >
                  {row.title}
                </span>
                {row.meta === undefined ? null : (
                  <span className="min-w-0 flex-1 truncate text-small text-tertiary">
                    {row.meta}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
      {provider?.hint === undefined || rows.length === 0 ? null : (
        <p className="border-t border-subtle px-3 py-1.5 text-small text-tertiary">
          {text(provider.hint)}
        </p>
      )}
    </div>
  )
}
