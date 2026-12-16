import { PanelLeftClose, Plus, Search } from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { cx, focusRing, focusRingInset } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { TINT } from "../primitives/tones.ts"
import { matchingItems } from "./layout.ts"
import { FLOW_DRAG_TYPE, type FlowPickItem } from "./model.ts"

/** Calls `onClose` on a pointer down outside `root`, or Escape. */
const useDismiss = (root: RefObject<HTMLElement | null>, onClose: () => void) => {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (root.current !== null && !root.current.contains(event.target as Node)) close.current()
    }
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        close.current()
      }
    }
    document.addEventListener("pointerdown", onPointer, true)
    document.addEventListener("keydown", onKey, true)
    return () => {
      document.removeEventListener("pointerdown", onPointer, true)
      document.removeEventListener("keydown", onKey, true)
    }
  }, [root])
}

/** Lists what can be added, dragged onto the canvas or clicked; on the left of the canvas. */
export function FlowPalette({
  items,
  onPick,
  onHide,
  searchRef,
}: {
  readonly items: ReadonlyArray<FlowPickItem>
  readonly onPick: (type: string) => void
  readonly onHide: () => void
  readonly searchRef?: RefObject<HTMLInputElement | null> | undefined
}) {
  const t = useT(ComponentsMessages)
  const [query, setQuery] = useState("")
  const found = matchingItems(items, query)
  return (
    <aside
      aria-label={t("flowItems")}
      className="nowheel absolute top-3 bottom-3 left-3 z-10 flex w-64 flex-col overflow-hidden rounded-xl border border-default bg-raised shadow-lg"
    >
      <header className="flex items-center justify-between gap-2 pt-2.5 pr-2 pl-3.5">
        <h2 className="text-heading text-primary">{t("flowItems")}</h2>
        <button
          type="button"
          onClick={onHide}
          aria-label={t("flowHide")}
          title={t("flowHide")}
          className={cx(
            focusRing,
            "rounded-md p-1.5 text-tertiary transition hover:bg-hover hover:text-primary",
          )}
        >
          <PanelLeftClose className="size-4" aria-hidden />
        </button>
      </header>
      <div className="px-2.5 pt-1.5 pb-2">
        <SearchInput
          value={query}
          onChange={setQuery}
          inputRef={searchRef}
          onKeyDown={(event) => {
            const first = found[0]
            if (event.key === "Enter" && first !== undefined) onPick(first.type)
            if (event.key === "Escape") {
              if (query === "") event.currentTarget.blur()
              setQuery("")
            }
          }}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        <Groups items={found}>
          {(item) => (
            <button
              type="button"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(FLOW_DRAG_TYPE, item.type)
                event.dataTransfer.effectAllowed = "move"
              }}
              onClick={() => onPick(item.type)}
              title={item.description}
              className={cx(
                focusRingInset,
                "flex w-full cursor-grab items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition hover:bg-hover active:cursor-grabbing",
              )}
            >
              <ItemContent item={item} />
            </button>
          )}
        </Groups>
        {found.length === 0 && <NoResult />}
      </div>
      <p className="border-t border-subtle px-3.5 py-2.5 text-caption text-secondary">
        {t("flowHint")}
      </p>
    </aside>
  )
}

/** Shows the palette again once hidden. */
export function FlowPaletteButton({ onShow }: { readonly onShow: () => void }) {
  const t = useT(ComponentsMessages)
  return (
    <button
      type="button"
      onClick={onShow}
      className={cx(
        focusRing,
        "absolute top-3 left-3 z-10 inline-flex items-center gap-2 rounded-lg border border-default bg-raised px-3 py-1.5 text-body font-medium text-primary shadow-sm transition hover:bg-hover",
      )}
    >
      <span className="flex size-4 items-center justify-center rounded bg-primary text-primary-fg">
        <Plus className="size-3" strokeWidth={3} aria-hidden />
      </span>
      {t("flowAdd")}
    </button>
  )
}

/**
 * The menu that adds a card at a given place: after the "+" of an exit, or where a connection
 * was dropped. Arrows pick, Enter adds, Escape, Tab or a click elsewhere closes.
 */
export function FlowQuickAdd({
  items,
  left,
  top,
  context,
  onPick,
  onClose,
}: {
  readonly items: ReadonlyArray<FlowPickItem>
  /** From the top left corner of the canvas. */
  readonly left: number
  readonly top: number
  /** Where the card goes (after which exit). */
  readonly context: string | undefined
  readonly onPick: (type: string) => void
  readonly onClose: () => void
}) {
  const t = useT(ComponentsMessages)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const list = useId()
  useDismiss(root, onClose)
  const found = matchingItems(items, query)
  const index = Math.min(active, found.length - 1)
  useEffect(() => {
    root.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView?.({ block: "nearest" })
  }, [index])
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const move = ({ ArrowDown: 1, ArrowUp: -1 } as Record<string, number>)[event.key]
    if (move !== undefined && found.length > 0) {
      event.preventDefault()
      setActive((index + move + found.length) % found.length)
    }
    const item = found[index]
    if (event.key === "Enter" && item !== undefined) {
      // The focus goes back to the "+" that opened me, which the same Enter would click again.
      event.preventDefault()
      onPick(item.type)
    }
  }
  return (
    <div
      ref={root}
      role="dialog"
      aria-label={t("flowAdd")}
      style={{ left, top }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onClose()
      }}
      className="nowheel absolute z-20 flex max-h-96 w-72 flex-col overflow-hidden rounded-xl border border-default bg-overlay shadow-lg"
    >
      <div className="border-b border-subtle p-2.5">
        <p className="truncate px-1 pb-2 text-small font-medium text-secondary">
          {context ?? t("flowAdd")}
        </p>
        <SearchInput
          autoFocus
          value={query}
          onChange={(value) => {
            setQuery(value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          combobox={{ list, active: `${list}-${index}` }}
        />
      </div>
      <div
        id={list}
        role="listbox"
        aria-label={t("flowItems")}
        className="min-h-0 flex-1 overflow-y-auto p-1.5"
      >
        <Groups items={found}>
          {(item, itemIndex) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard goes through the search field
            <div
              id={`${list}-${itemIndex}`}
              role="option"
              tabIndex={-1}
              aria-selected={itemIndex === index}
              data-index={itemIndex}
              onMouseMove={() => setActive(itemIndex)}
              onClick={() => onPick(item.type)}
              className={cx(
                "flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5",
                itemIndex === index && "bg-selected",
              )}
            >
              <ItemContent item={item} />
            </div>
          )}
        </Groups>
        {found.length === 0 && <NoResult />}
      </div>
    </div>
  )
}

function SearchInput({
  value,
  onChange,
  onKeyDown,
  autoFocus = false,
  combobox,
  inputRef,
}: {
  readonly value: string
  readonly onChange: (value: string) => void
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  readonly autoFocus?: boolean
  readonly combobox?: { readonly list: string; readonly active: string }
  readonly inputRef?: RefObject<HTMLInputElement | null> | undefined
}) {
  const t = useT(ComponentsMessages)
  return (
    <label className="flex items-center gap-2 rounded-lg bg-field px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-accent-soft">
      <Search className="size-3.5 shrink-0 text-tertiary" aria-hidden />
      <input
        ref={inputRef}
        // biome-ignore lint/a11y/noAutofocus: the menu was just opened to pick a card
        autoFocus={autoFocus}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t("flowSearch")}
        aria-label={t("flowSearch")}
        {...(combobox === undefined
          ? {}
          : {
              role: "combobox",
              "aria-expanded": true,
              "aria-controls": combobox.list,
              "aria-activedescendant": combobox.active,
            })}
        className="w-full bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
      />
    </label>
  )
}

/** `items`, already in group order, under the name of their group. */
function Groups({
  items,
  children,
}: {
  readonly items: ReadonlyArray<FlowPickItem>
  readonly children: (item: FlowPickItem, index: number) => ReactNode
}) {
  const groups = [...new Set(items.map((item) => item.group))]
  return groups.map((group) => {
    const inGroup = items.filter((item) => item.group === group)
    return (
      // biome-ignore lint/a11y/useSemanticElements: a group of options in a listbox, where a fieldset has no place.
      <section key={group} role="group" aria-label={group} className="pt-1.5">
        <h3 className="px-2 pb-1 text-caption font-semibold tracking-wider text-tertiary uppercase">
          {group}
        </h3>
        {inGroup.map((item) => (
          <div key={item.type}>{children(item, items.indexOf(item))}</div>
        ))}
      </section>
    )
  })
}

function ItemContent({ item }: { readonly item: FlowPickItem }) {
  const Icon = item.icon
  return (
    <>
      <span
        className={cx(
          "flex size-8 shrink-0 items-center justify-center rounded-lg [&>svg]:size-4",
          TINT[item.tint],
        )}
      >
        <Icon aria-hidden />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-body font-medium text-primary">{item.label}</span>
        <span className="mt-0.5 block truncate text-small text-secondary">{item.description}</span>
      </span>
    </>
  )
}

function NoResult() {
  const t = useT(ComponentsMessages)
  return <p className="px-3 py-6 text-center text-body text-secondary">{t("flowNoResult")}</p>
}
