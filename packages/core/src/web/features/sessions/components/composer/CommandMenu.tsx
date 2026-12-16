import type { Session } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Kbd, Spinner } from "@daive/sdk/ui"
import type { Completion, CompletionSource, Contributed } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  type KeyboardEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from "react"
import { SessionsWebMessages } from "../../messages.ts"
import { enterOf, rankCompletions } from "../../model/commandModel.ts"

/** What the composer asks of the list while it shows. */
export interface CommandMenuHandle {
  /**
   * A key of the field: `true` when the list took it (arrows, Tab, Escape, Enter that completes);
   * `false` lets the composer go on (Enter on a command that is fully typed sends it).
   */
  readonly onKey: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean
}

type Items = AsyncResult.AsyncResult<ReadonlyArray<Completion>, unknown>

const NONE: Atom.Atom<Items> = Atom.make(AsyncResult.success<ReadonlyArray<Completion>>([]))

/** The items of one source for `session`, its failure kept to itself. */
const useItems = (source: CompletionSource, session: Session): Items => {
  const atom = useMemo(() => {
    try {
      return source.items(session)
    } catch {
      return NONE
    }
  }, [source, session])
  return useAtomValue(atom)
}

/** Reads every source's items, mounted once per source (a hook per source, in a fixed order). */
const SourceItems = ({
  source,
  session,
  onItems,
}: {
  readonly source: Contributed<CompletionSource>
  readonly session: Session
  readonly onItems: (id: string, items: Items) => void
}) => {
  const items = useItems(source.value, session)
  useEffect(() => onItems(source.value.id, items), [items, onItems, source.value.id])
  return null
}

/**
 * What `/` offers in a session's composer, above the field:
 * the items of the plugins' sources that match what follows `/`, best first. The field keeps the
 * focus; the arrows move, Enter or Tab completes, Enter sends a command that is fully typed and
 * takes nothing, Escape closes until the message changes.
 */
export const CommandMenu = ({
  session,
  text,
  query,
  sources,
  listId,
  onChoose,
  onClose,
  onActive,
  ref,
}: {
  readonly session: Session
  /** The whole message: `/rev`. */
  readonly text: string
  /** What follows `/`. */
  readonly query: string
  readonly sources: ReadonlyArray<Contributed<CompletionSource>>
  readonly listId: string
  readonly onChoose: (item: Completion) => void
  readonly onClose: () => void
  /** The id of the active row, for the field's `aria-activedescendant`. */
  readonly onActive: (id: string | undefined) => void
  readonly ref?: Ref<CommandMenuHandle>
}) => {
  const t = useT(SessionsWebMessages)
  const say = useText()
  const [read, setRead] = useState<ReadonlyMap<string, Items>>(new Map())
  const onItems = useMemo(
    () => (id: string, items: Items) =>
      setRead((now) => (now.get(id) === items ? now : new Map(now).set(id, items))),
    [],
  )
  const results = sources.map((source) => read.get(source.value.id))
  const all = results.flatMap((result) =>
    result !== undefined && AsyncResult.isSuccess(result) ? result.value : [],
  )
  const failed = results.some((result) => result !== undefined && AsyncResult.isFailure(result))
  const waiting = results.some((result) => result === undefined || AsyncResult.isInitial(result))
  const rows = rankCompletions(all, query)

  const [active, setActive] = useState(0)
  const at = rows.length === 0 ? -1 : Math.min(active, rows.length - 1)
  const rowId = (index: number) => `${listId}-${index}`
  useEffect(() => setActive(0), [query])
  useEffect(() => onActive(at === -1 ? undefined : rowId(at)), [at, onActive, listId])
  useEffect(() => () => onActive(undefined), [onActive])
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
      const row = rows[at]
      if (event.key === "Tab") {
        if (row !== undefined) onChoose(row)
        return true
      }
      if (event.key === "Enter" && !event.shiftKey) {
        const what = enterOf(text, row)
        if (what === "complete" && row !== undefined) {
          onChoose(row)
          return true
        }
        return false
      }
      return false
    },
  }))

  const heading = sources.map((source) => say(source.value.label)).join(" · ")
  const status =
    failed && rows.length === 0
      ? t("commandFailed")
      : waiting && rows.length === 0
        ? t("mentionSearching")
        : rows.length === 0
          ? t("mentionNoItem")
          : null

  return (
    <div className="absolute inset-x-0 bottom-full z-20 mb-2 flex max-h-80 flex-col overflow-hidden rounded-xl border border-field-line bg-overlay text-primary shadow-md">
      {sources.map((source) => (
        <SourceItems key={source.value.id} source={source} session={session} onItems={onItems} />
      ))}
      <div className="flex items-center justify-between gap-2 border-b border-subtle px-3 py-1.5 text-small text-secondary">
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {heading}
          {waiting && rows.length > 0 ? <Spinner size={14} /> : null}
        </span>
        <span className="hidden shrink-0 items-center gap-1 text-tertiary sm:flex">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          {t("mentionHint")} · <Kbd>↵</Kbd>
          {t("mentionTake")} · <Kbd>Esc</Kbd>
          {t("mentionClose")}
        </span>
      </div>
      {status === null ? null : (
        <p role="status" className="px-3 py-2.5 text-small text-secondary">
          {status}
        </p>
      )}
      {rows.length === 0 ? null : (
        <div
          id={listId}
          role="listbox"
          aria-label={heading}
          className="flex flex-col gap-px overflow-y-auto p-1"
        >
          {rows.map((row, index) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the field's (aria-activedescendant).
            <div
              key={row.key}
              id={rowId(index)}
              role="option"
              tabIndex={-1}
              aria-selected={index === at}
              data-highlighted={index === at ? "" : undefined}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => index !== at && setActive(index)}
              onClick={() => onChoose(row)}
              className="flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-body select-none data-highlighted:bg-hover"
            >
              <span className="shrink-0 font-mono text-small">{row.title}</span>
              {row.hint === null ? null : (
                <span className="shrink-0 font-mono text-small text-tertiary">{row.hint}</span>
              )}
              <span className="min-w-0 flex-1 truncate text-small text-tertiary">
                {row.description ?? ""}
              </span>
              {row.badge === null ? null : (
                <span className="shrink-0 rounded-sm bg-sunken px-1.5 py-0.5 text-[11px] text-secondary">
                  {typeof row.badge === "string" ? row.badge : say(row.badge)}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
