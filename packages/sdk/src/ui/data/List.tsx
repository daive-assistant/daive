import { DndContext, type DragEndEvent, PointerSensor, useSensor, useSensors } from "@dnd-kit/core"
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable"
import { ArrowUpRight, ChevronRight, GripVertical } from "lucide-react"
import {
  type CSSProperties,
  createContext,
  Fragment,
  isValidElement,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { cx, focusRing, focusRingInset } from "../internal/cx.ts"
import { type Text, useT, useText } from "../internal/i18n.tsx"
import { isMac } from "../internal/platform.ts"
import { useReducedMotion } from "../internal/useReducedMotion.ts"
import { ComponentsMessages } from "../messages.ts"
import { Dialog } from "../overlay/Dialog.tsx"
import type { MenuEntry } from "../overlay/Menu.tsx"
import { Tooltip } from "../overlay/Tooltip.tsx"
import { toast } from "../overlay/toastStore.ts"
import { Button } from "../primitives/Button.tsx"
import { Checkbox } from "../primitives/Checkbox.tsx"
import { Input } from "../primitives/Input.tsx"
import { TONE_EDGE, TONE_EDGE_OF_ROW } from "../primitives/tones.ts"
import type { Tone } from "../types.ts"
import { selectAllState, toggleAll } from "./listSelection.ts"
import { keptOrder, type MovedTo, movedDown, movedTo, movedUp, neighboursOf } from "./sortModel.ts"

/** Which rows are selected, by key. */
export interface Selection {
  readonly selected: ReadonlySet<string>
  readonly onChange: (next: ReadonlySet<string>) => void
}

/** What a row of a sortable list is given to draw: its handle, its state, its menu's first items. */
export interface RowSort {
  /** The grip to put first in the row (`null`: nothing to move, the row alone or unmovable). */
  readonly handle: ReactNode
  /** The row is lifted, by the keys or the pointer. */
  readonly lifted: boolean
  /** The row moved, and the server has not said yet. */
  readonly saving: boolean
  /** The moves, then a separator: what the row's menu (`a`) starts with. */
  readonly menu: ReadonlyArray<MenuEntry>
}

/** A list I put in order: by the grip, by `Alt+↑` and `Alt+↓`, or by its rows' menus. */
export interface SortableOptions<T> {
  /** The row's name, in the announcements and the menu. */
  readonly nameOf: (item: T) => string
  /**
   * The rows moved (the focused one, or the selection it is in), their new place and its
   * neighbours there. A text says why it was refused: the rows go back and a toast says it.
   */
  readonly onMove: (ids: ReadonlyArray<string>, to: MovedTo) => Promise<Text | null>
  /** The order under the pointer or the keys while a row is lifted; `null` once dropped or cancelled. */
  readonly onPreview?: ((order: ReadonlyArray<string> | null) => void) | undefined
  /** Said after "Position 1 of 4": "starts around 14:24". */
  readonly announce?: ((id: string, order: ReadonlyArray<string>) => string | null) | undefined
  readonly movable?: ((item: T) => boolean) | undefined
  /** Why nothing can move now ("Not connected: nothing can move now."): the grips are inactive. */
  readonly disabled?: string | undefined
}

export interface ListProps<T> {
  readonly items: ReadonlyArray<T>
  readonly getKey: (item: T) => string
  /** One row, usually a `Row`. */
  readonly renderRow: (
    item: T,
    state: {
      readonly focused: boolean
      readonly selected: boolean
      /** With `sortable`: the grip, the state of the move and the menu's moves. */
      readonly sort?: RowSort | undefined
    },
  ) => ReactNode
  /**
   * Rows get a checkbox, and the list a "Select all" box above them; `x` toggles,
   * Shift+`x` selects a range, Mod+A selects all.
   */
  readonly selection?: Selection | undefined
  /** `Enter` on a row: by default its link is followed. */
  readonly onOpen?: ((item: T) => void) | undefined
  /**
   * The page's own keys, on the row that has the focus: given the event and the row's item,
   * `true` means the key is taken (the browser and the page's handlers never see it), `false`
   * lets it go. The list keeps its own keys first and never hands them over: the arrows, `j`,
   * `k`, `Home`, `End`, `Enter`, `a` (and Mod+A), `x` (and Shift+`x`), `Esc`, and `Alt` with an
   * arrow when `sortable`. Keys typed in a field or on a button of the row are theirs.
   */
  readonly onKey?: ((event: KeyboardEvent<HTMLElement>, item: T) => boolean) | undefined
  readonly "aria-label": string
  /** Rows with the same group are listed under its name, in the order groups first appear. */
  readonly grouped?: ((item: T) => string) | undefined
  /**
   * How a group is named, instead of its name in v0's grey label: a tinted `GroupLabel` with its
   * count. Given the group's id, its row count and the id its list is labelled by.
   */
  readonly groupLabel?: ((group: string, count: number, id: string) => ReactNode) | undefined
  /** `card`: v0's list, a white box, radius 12, lines between; `plain`: the lines only. */
  readonly variant?: "card" | "plain" | undefined
  /** The checkbox's accessible name for a row ("Select fix-login"). */
  readonly selectLabel?: ((item: T) => string) | undefined
  /** The rows can be put in order (not with `grouped`, which it ignores). */
  readonly sortable?: SortableOptions<T> | undefined
  readonly className?: string | undefined
}

const InList = createContext(false)

/** The tone line of the row inside, drawn by the list item so that it starts at the row's edge. */
const ROW_EDGE = cx(
  "has-[[data-row-tone]]:before:absolute has-[[data-row-tone]]:before:inset-y-1.5",
  "has-[[data-row-tone]]:before:left-0 has-[[data-row-tone]]:before:w-0.5",
  "has-[[data-row-tone]]:before:rounded-full",
  TONE_EDGE_OF_ROW,
)

/** A move sent to the server and not confirmed yet: the rows stay where I put them meanwhile. */
interface Pending<T> {
  readonly order: ReadonlyArray<string>
  readonly moving: ReadonlyArray<string>
  /** The items when it was sent: once they change after the answer, they say the server's order. */
  readonly base: ReadonlyArray<T>
  readonly saving: boolean
  readonly n: number
}

/** A row lifted, by the keys (it moves in the list) or by the pointer (dnd-kit draws it). */
interface Lift {
  readonly id: string
  readonly name: string
  readonly order: ReadonlyArray<string>
  /** Its place when it was lifted, from 0. */
  readonly from: number
  readonly via: "keys" | "pointer"
}

/** What dnd-kit gives a sortable row: its node, its grip, and where it is drawn during a drag. */
interface SortBits {
  readonly setNodeRef: (node: HTMLElement | null) => void
  readonly setActivatorNodeRef: (node: HTMLElement | null) => void
  readonly attributes: Readonly<Record<string, unknown>>
  readonly listeners: Readonly<Record<string, unknown>> | undefined
  readonly style: CSSProperties
  readonly dragging: boolean
}

/** One row of a sortable list, under dnd-kit's contexts. */
const SortableItem = ({
  id,
  disabled,
  reduced,
  children,
}: {
  readonly id: string
  readonly disabled: boolean
  readonly reduced: boolean
  readonly children: (bits: SortBits) => ReactNode
}) => {
  const sortable = useSortable({ id, disabled, ...(reduced ? { transition: null } : {}) })
  const { transform } = sortable
  return children({
    setNodeRef: sortable.setNodeRef,
    setActivatorNodeRef: sortable.setActivatorNodeRef,
    attributes: sortable.attributes as unknown as Readonly<Record<string, unknown>>,
    listeners: sortable.listeners,
    style: {
      transform:
        transform === null
          ? undefined
          : `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)`,
      transition: sortable.transition,
    },
    dragging: sortable.isDragging,
  })
}

/** Nothing for dnd-kit to say: the list says it, in its own words. */
const SILENT = {
  onDragStart: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
}

const sameOrder = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && a.every((id, place) => id === b[place])

/**
 * Rows as one tab stop (roving focus): arrows or `j` / `k` move, `Enter` opens, `a` opens the
 * row's actions, `x` selects, `Esc` clears the selection. With a selection, a "Select all" box heads the list, in the column of the rows' boxes.
 * With `sortable`, `Alt+↑` and `Alt+↓` move the row (or the selection it is in), `Space` on its
 * grip lifts it, and every place is said to a screen reader.
 */
export const List = <T,>({
  items,
  getKey,
  renderRow,
  selection,
  onOpen,
  onKey,
  grouped,
  groupLabel,
  variant = "card",
  selectLabel,
  sortable: sortableOption,
  className,
  ...aria
}: ListProps<T>) => {
  const t = useT(ComponentsMessages)
  const text = useText()
  const reduced = useReducedMotion()
  const sortable = grouped === undefined ? sortableOption : undefined
  const [focused, setFocused] = useState(0)
  const anchor = useRef<number | null>(null)
  const container = useRef<HTMLUListElement & HTMLDivElement>(null)
  const [pending, setPending] = useState<Pending<T> | null>(null)
  const [lift, setLift] = useState<Lift | null>(null)
  const [said, setSaid] = useState({ text: "", n: 0 })
  const [placing, setPlacing] = useState<{ readonly key: string; readonly value: string } | null>(
    null,
  )
  const refocus = useRef<{ readonly key: string; readonly on: "row" | "handle" } | null>(null)
  const sent = useRef(0)
  const instructionsId = useId()
  const reasonId = useId()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  // The order shown: the server's, with a move not confirmed yet and a row lifted by the keys
  // where I put them.
  const ids = items.map(getKey)
  let settled: ReadonlyArray<string> = ids
  if (sortable !== undefined && pending !== null && (pending.saving || pending.base === items)) {
    settled = keptOrder(pending.order, ids, pending.moving)
  }
  const order =
    sortable !== undefined && lift?.via === "keys"
      ? keptOrder(lift.order, settled, [lift.id])
      : settled
  const byKey = new Map(items.map((item) => [getKey(item), item]))
  const shown = order === ids ? items : order.flatMap((key) => byKey.get(key) ?? [])
  const current = Math.min(focused, Math.max(0, shown.length - 1))

  const liftRef = useRef(lift)
  liftRef.current = lift

  // Once the server answered, its next order replaces mine.
  useEffect(() => {
    if (pending !== null && !pending.saving && pending.base !== items) setPending(null)
  }, [pending, items])

  const say = (words: string) => setSaid((before) => ({ text: words, n: before.n + 1 }))
  const nameOf = (key: string): string => {
    const item = byKey.get(key)
    return item === undefined || sortable === undefined ? key : sortable.nameOf(item)
  }
  const positionWords = (key: string, within: ReadonlyArray<string>): string => {
    const position = within.indexOf(key) + 1
    const more = sortable?.announce?.(key, within) ?? null
    return more === null || more === ""
      ? t("sortPosition", { position, total: within.length })
      : t("sortPositionMore", { position, total: within.length, more })
  }

  // A lifted row that left the list: the gesture ends, nothing moved, and the page says why.
  useEffect(() => {
    if (lift === null || ids.includes(lift.id)) return
    setLift(null)
    sortable?.onPreview?.(null)
    const words = t("sortLeft", { name: lift.name })
    say(words)
    toast({ tone: "warning", title: words })
  })

  // A row that moved under the focus keeps it: React may have moved its node.
  useLayoutEffect(() => {
    const wanted = refocus.current
    if (wanted === null || container.current === null) return
    refocus.current = null
    const selector = wanted.on === "row" ? "[data-list-key]" : "[data-sort-handle]"
    const attribute = wanted.on === "row" ? "data-list-key" : "data-sort-handle"
    const target = [...container.current.querySelectorAll<HTMLElement>(selector)].find(
      (element) => element.getAttribute(attribute) === wanted.key,
    )
    if (target !== undefined && document.activeElement !== target) target.focus()
  })

  const focusAt = (index: number) => {
    const next = Math.max(0, Math.min(shown.length - 1, index))
    setFocused(next)
    container.current?.querySelector<HTMLElement>(`[data-list-index="${next}"]`)?.focus()
  }

  const toggle = (index: number, range: boolean) => {
    if (selection === undefined) return
    const item = shown[index]
    if (item === undefined) return
    const next = new Set(selection.selected)
    if (range && anchor.current !== null) {
      const [from, to] = [Math.min(anchor.current, index), Math.max(anchor.current, index)]
      for (const ranged of shown.slice(from, to + 1)) next.add(getKey(ranged))
    } else {
      const key = getKey(item)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      anchor.current = index
    }
    selection.onChange(next)
  }

  const movableKey = (key: string): boolean => {
    const item = byKey.get(key)
    return item !== undefined && (sortable?.movable?.(item) ?? true)
  }
  /** The rows a gesture on `key` moves: the selection it is in, or itself. */
  const movingFor = (key: string): ReadonlyArray<string> =>
    selection?.selected.has(key) === true
      ? order.filter((id) => selection.selected.has(id) && movableKey(id))
      : movableKey(key)
        ? [key]
        : []

  /** Shows `next` at once and sends the move; a refusal puts the rows back and says why. */
  const commit = (next: ReadonlyArray<string>, moving: ReadonlyArray<string>) => {
    if (sortable === undefined || moving.length === 0 || sameOrder(next, settled)) return
    const n = ++sent.current
    setPending({ order: next, moving, base: items, saving: true, n })
    const refused = (words: string) => {
      setPending((before) => (before?.n === n ? null : before))
      say(words)
      toast({ tone: "danger", title: words })
    }
    sortable.onMove(moving, neighboursOf(next, moving)).then(
      (why) =>
        why === null
          ? setPending((before) => (before?.n === n ? { ...before, saving: false } : before))
          : refused(text(why)),
      () => refused(t("failedGeneric")),
    )
  }

  /** Moves the rows of `key` to `next` (built from the order shown), the focus with them. */
  const moveNow = (
    key: string,
    build: (ids: ReadonlyArray<string>, moving: ReadonlyArray<string>) => ReadonlyArray<string>,
  ) => {
    if (sortable === undefined || sortable.disabled !== undefined || lift !== null) return
    const moving = movingFor(key)
    if (moving.length === 0) return
    const next = build(settled, moving)
    if (sameOrder(next, settled)) return
    refocus.current = { key, on: "row" }
    setFocused(Math.max(0, next.indexOf(key)))
    commit(next, moving)
    say(positionWords(key, next))
  }

  const endLift = () => {
    setLift(null)
    sortable?.onPreview?.(null)
  }

  const onHandleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, key: string) => {
    if (sortable === undefined) return
    const lifted = lift?.via === "keys" && lift.id === key ? lift : null
    if (lifted !== null) {
      const step =
        event.key === "ArrowUp" || event.key === "ArrowDown"
          ? (event.key === "ArrowUp" ? movedUp : movedDown)(order, [key])
          : null
      if (step !== null) {
        event.preventDefault()
        event.stopPropagation()
        if (sameOrder(step, order)) return
        setLift({ ...lifted, order: step })
        refocus.current = { key, on: "handle" }
        setFocused(step.indexOf(key))
        sortable.onPreview?.(step)
        say(positionWords(key, step))
        return
      }
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault()
        event.stopPropagation()
        endLift()
        refocus.current = { key, on: "handle" }
        commit(order, [key])
        say(t("sortDropped", { position: order.indexOf(key) + 1, total: order.length }))
        return
      }
      if (event.key === "Escape" || event.key === "Tab") {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
        }
        endLift()
        refocus.current = { key, on: "handle" }
        const back = Math.min(lifted.from, settled.length - 1)
        setFocused(Math.max(0, back))
        say(t("sortCancelled", { position: back + 1, total: settled.length }))
      }
      return
    }
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault()
      event.stopPropagation()
      moveNow(key, event.key === "ArrowUp" ? movedUp : movedDown)
      return
    }
    if (event.key === " ") {
      event.preventDefault()
      event.stopPropagation()
      if (sortable.disabled !== undefined || lift !== null) return
      const from = order.indexOf(key)
      const name = nameOf(key)
      setLift({ id: key, name, order, from, via: "keys" })
      sortable.onPreview?.(order)
      say(t("sortLifted", { name, position: from + 1, total: order.length }))
    }
  }

  // The focus left a grip lifted by the keys (a click elsewhere): the row goes back.
  const onHandleBlur = (key: string) => {
    requestAnimationFrame(() => {
      const lifted = liftRef.current
      if (lifted?.via !== "keys" || lifted.id !== key) return
      const element = document.activeElement
      if (element instanceof HTMLElement && element.getAttribute("data-sort-handle") === key) return
      endLift()
      const back = Math.min(lifted.from, Math.max(0, settled.length - 1))
      say(t("sortCancelled", { position: back + 1, total: settled.length }))
    })
  }

  const onDragStart = ({ active }: { readonly active: { readonly id: string | number } }) => {
    if (sortable === undefined) return
    const key = String(active.id)
    const from = order.indexOf(key)
    const name = nameOf(key)
    setLift({ id: key, name, order, from, via: "pointer" })
    sortable.onPreview?.(order)
    say(t("sortLifted", { name, position: from + 1, total: order.length }))
  }
  const overOrder = (
    event: Pick<DragEndEvent, "active" | "over">,
  ): ReadonlyArray<string> | null => {
    const key = String(event.active.id)
    if (event.over === null || !order.includes(key)) return null
    const to = order.indexOf(String(event.over.id))
    return to === -1 ? null : movedTo(order, [key], to)
  }
  const onDragOver = (event: Pick<DragEndEvent, "active" | "over">) => {
    const next = overOrder(event)
    if (next === null || sortable === undefined) return
    sortable.onPreview?.(next)
    say(positionWords(String(event.active.id), next))
  }
  const onDragEnd = (event: Pick<DragEndEvent, "active" | "over">) => {
    const lifted = liftRef.current
    endLift()
    const key = String(event.active.id)
    const next = overOrder(event)
    if (next === null) {
      if (lifted !== null && order.includes(key)) {
        say(t("sortCancelled", { position: order.indexOf(key) + 1, total: order.length }))
      }
      return
    }
    commit(next, [key])
    say(t("sortDropped", { position: next.indexOf(key) + 1, total: next.length }))
  }
  const onDragCancel = () => {
    const lifted = liftRef.current
    endLift()
    if (lifted !== null && order.includes(lifted.id)) {
      say(t("sortCancelled", { position: order.indexOf(lifted.id) + 1, total: order.length }))
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>, index: number) => {
    // Keys typed in a field or on a button of the row belong to them.
    if (event.target !== event.currentTarget) return
    const mod = isMac() ? event.metaKey : event.ctrlKey
    const item = shown[index]
    if (item === undefined) return
    if (
      sortable !== undefined &&
      event.altKey &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      event.preventDefault()
      moveNow(getKey(item), event.key === "ArrowUp" ? movedUp : movedDown)
      return
    }
    switch (event.key) {
      case "ArrowDown":
      case "j":
        event.preventDefault()
        focusAt(index + 1)
        return
      case "ArrowUp":
      case "k":
        event.preventDefault()
        focusAt(index - 1)
        return
      case "Home":
        event.preventDefault()
        focusAt(0)
        return
      case "End":
        event.preventDefault()
        focusAt(shown.length - 1)
        return
      case "Enter": {
        event.preventDefault()
        if (onOpen !== undefined) onOpen(item)
        else event.currentTarget.querySelector<HTMLElement>("[data-row-link]")?.click()
        return
      }
      case "a":
      case "A":
        if (mod && selection !== undefined) {
          event.preventDefault()
          selection.onChange(new Set(shown.map(getKey)))
          return
        }
        if (!mod && !event.shiftKey) {
          const trigger = event.currentTarget.querySelector<HTMLElement>("[data-actions]")
          if (trigger !== null) {
            event.preventDefault()
            // A menu opens on a key, not on a synthetic click; a plain button on its click.
            trigger.focus()
            const opened = !trigger.dispatchEvent(
              new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }),
            )
            if (!opened) trigger.click()
          }
        }
        return
      case "x":
      case "X":
        if (selection !== undefined) {
          event.preventDefault()
          toggle(index, event.shiftKey)
        }
        return
      case "Escape":
        // A selection goes first; with none, Escape is the page's (a dialog, a search field).
        if (selection !== undefined && selection.selected.size > 0) {
          event.preventDefault()
          event.stopPropagation()
          anchor.current = null
          selection.onChange(new Set())
        }
        return
      default:
        // Any other key is the page's, when it takes it.
        if (onKey?.(event, item)) {
          event.preventDefault()
          event.stopPropagation()
        }
    }
  }

  /** The moves of a row's menu: what `a` opens with. */
  const menuOf = (key: string, index: number): ReadonlyArray<MenuEntry> => {
    const off = sortable?.disabled
    const blocked = (edge: boolean) =>
      off !== undefined ? { disabledReason: off } : edge ? { disabled: true } : {}
    const last = shown.length - 1
    return [
      {
        key: "sort-up",
        label: t("moveUp"),
        shortcut: "Alt+Up",
        onSelect: () => moveNow(key, movedUp),
        ...blocked(index === 0),
      },
      {
        key: "sort-down",
        label: t("moveDown"),
        shortcut: "Alt+Down",
        onSelect: () => moveNow(key, movedDown),
        ...blocked(index === last),
      },
      {
        key: "sort-top",
        label: t("moveTop"),
        onSelect: () => moveNow(key, (within, moving) => movedTo(within, moving, 0)),
        ...blocked(index === 0),
      },
      {
        key: "sort-bottom",
        label: t("moveBottom"),
        onSelect: () => moveNow(key, (within, moving) => movedTo(within, moving, within.length)),
        ...blocked(index === last),
      },
      {
        key: "sort-position",
        label: t("moveToPosition"),
        onSelect: () => setPlacing({ key, value: String(index + 1) }),
        ...blocked(false),
      },
      { type: "separator", key: "sort-end" },
    ]
  }

  const handleOf = (key: string, item: T, index: number, bits: SortBits, lifted: boolean) => {
    if (sortable === undefined || shown.length < 2 || !(sortable.movable?.(item) ?? true)) {
      return null
    }
    const off = sortable.disabled !== undefined
    const button = (
      <button
        type="button"
        ref={bits.setActivatorNodeRef}
        {...bits.attributes}
        {...(off ? {} : bits.listeners)}
        data-sort-handle={key}
        aria-label={t("sortHandle", { name: sortable.nameOf(item) })}
        aria-describedby={off ? reasonId : instructionsId}
        aria-disabled={off || undefined}
        aria-pressed={lifted || undefined}
        tabIndex={index === current ? 0 : -1}
        onKeyDown={(event) => onHandleKeyDown(event, key)}
        onBlur={() => onHandleBlur(key)}
        className={cx(
          "relative z-[1] flex size-6 shrink-0 touch-none items-center justify-center rounded-md",
          "text-tertiary transition-colors duration-fast",
          off
            ? "cursor-not-allowed opacity-50"
            : "cursor-grab hover:bg-hover hover:text-secondary active:cursor-grabbing",
          lifted && "bg-selected text-accent",
          focusRing,
        )}
      >
        <GripVertical aria-hidden className="size-4" />
      </button>
    )
    return off ? <Tooltip content={sortable.disabled}>{button}</Tooltip> : button
  }

  const row = (item: T, index: number, bits?: SortBits) => {
    const key = getKey(item)
    const selected = selection?.selected.has(key) ?? false
    const lifted =
      bits !== undefined && ((lift?.via === "keys" && lift.id === key) || bits.dragging)
    const saving = bits !== undefined && pending?.saving === true && pending.moving.includes(key)
    const sort: RowSort | undefined =
      bits === undefined
        ? undefined
        : {
            handle: handleOf(key, item, index, bits, lifted),
            lifted,
            saving,
            menu: menuOf(key, index),
          }
    return (
      <li
        key={key}
        ref={bits?.setNodeRef}
        style={bits?.style}
        tabIndex={index === current ? 0 : -1}
        data-list-index={index}
        data-list-key={key}
        data-selected={selected ? "" : undefined}
        data-lifted={lifted ? "" : undefined}
        aria-busy={saving || undefined}
        onFocus={(event) => {
          if (event.target === event.currentTarget) setFocused(index)
        }}
        onKeyDown={(event) => onKeyDown(event, index)}
        className={cx(
          "group/item relative flex items-center transition-colors duration-fast",
          "has-[[data-row-link]]:hover:bg-hover/60 data-selected:bg-selected/60",
          "data-lifted:z-10 data-lifted:bg-raised data-lifted:shadow-md",
          "data-lifted:ring-2 data-lifted:ring-focus data-lifted:ring-inset",
          ROW_EDGE,
          focusRingInset,
          variant === "card" ? "focus-visible:rounded-[11px]" : "focus-visible:rounded-lg",
        )}
      >
        {selection === undefined ? null : (
          <div
            className="flex items-center self-stretch pl-4"
            onClickCapture={(event: MouseEvent) => {
              if (event.shiftKey) {
                event.preventDefault()
                event.stopPropagation()
                toggle(index, true)
              }
            }}
          >
            <Checkbox
              checked={selected}
              onChange={() => toggle(index, false)}
              aria-label={selectLabel?.(item) ?? key}
            />
          </div>
        )}
        <div className="min-w-0 flex-1">
          {renderRow(item, {
            focused: index === current,
            selected,
            ...(sort === undefined ? {} : { sort }),
          })}
        </div>
      </li>
    )
  }

  const frame = cx(
    "flex flex-col",
    variant === "card"
      ? "divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised shadow-xs"
      : "divide-y divide-subtle",
    className,
  )

  const selectAll = (place: "head" | "above") =>
    selection === undefined || shown.length === 0 ? null : (
      <SelectAll
        selection={selection}
        keys={shown.map(getKey)}
        onToggle={() => {
          anchor.current = null
        }}
        className={cx(
          place === "head" && variant === "card" && "bg-sunken/60",
          // Above the groups' boxes, its box in their rows' column: past their 1 px border.
          place === "above" && variant === "card" && "pl-[17px]",
        )}
      />
    )

  const rows =
    sortable === undefined ? (
      shown.map((item, index) => row(item, index))
    ) : (
      <SortableContext items={order as Array<string>} strategy={verticalListSortingStrategy}>
        {shown.map((item, index) => {
          const key = getKey(item)
          return (
            <SortableItem
              key={key}
              id={key}
              reduced={reduced}
              disabled={
                sortable.disabled !== undefined ||
                lift?.via === "keys" ||
                shown.length < 2 ||
                !(sortable.movable?.(item) ?? true)
              }
            >
              {(bits) => row(item, index, bits)}
            </SortableItem>
          )
        })}
      </SortableContext>
    )

  const placingTotal = shown.length
  const placingValue = placing === null ? Number.NaN : Number(placing.value)
  const placingValid =
    Number.isInteger(placingValue) && placingValue >= 1 && placingValue <= placingTotal
  const place = () => {
    if (placing === null || !placingValid) return
    const key = placing.key
    setPlacing(null)
    moveNow(key, (within, moving) => movedTo(within, moving, placingValue - 1))
  }

  return (
    <InList value={true}>
      {grouped === undefined ? (
        // The box heads the rows, inside the list's frame; the rows stay the list. The same tree
        // with or without it: a selection that arrives later (once the catalog is read) keeps the
        // rows, and a menu open on one of them, mounted.
        <div ref={container} className={frame}>
          {selectAll("head")}
          {sortable === undefined ? (
            <ul aria-label={aria["aria-label"]} className="flex flex-col divide-y divide-subtle">
              {rows}
            </ul>
          ) : (
            <DndContext
              sensors={sensors}
              accessibility={{
                announcements: SILENT,
                screenReaderInstructions: { draggable: t("sortInstructions") },
              }}
              onDragStart={onDragStart}
              onDragOver={onDragOver}
              onDragEnd={onDragEnd}
              onDragCancel={onDragCancel}
            >
              <ul aria-label={aria["aria-label"]} className="flex flex-col divide-y divide-subtle">
                {rows}
              </ul>
            </DndContext>
          )}
        </div>
      ) : (
        // biome-ignore lint/a11y/useSemanticElements: a group of lists, not a form's fieldset.
        <div
          ref={container}
          role="group"
          aria-label={aria["aria-label"]}
          className="flex flex-col gap-5"
        >
          {selectAll("above")}
          {groupsOf(shown, grouped).map(([group, entries]) => (
            <Group
              key={group}
              label={group}
              className={frame}
              heading={
                groupLabel === undefined
                  ? undefined
                  : (id: string) => groupLabel(group, entries.length, id)
              }
            >
              {entries.map(([item, index]) => row(item, index))}
            </Group>
          ))}
        </div>
      )}
      {sortable === undefined ? null : (
        <>
          <span id={instructionsId} hidden>
            {t("sortInstructions")}
          </span>
          {sortable.disabled === undefined ? null : (
            <span id={reasonId} hidden>
              {sortable.disabled}
            </span>
          )}
          <div key={said.n} role="status" aria-live="polite" data-sort-said="" className="sr-only">
            {said.text}
          </div>
          <Dialog
            open={placing !== null}
            onOpenChange={(open) => {
              if (!open) setPlacing(null)
            }}
            size="sm"
            title={t("moveToPosition")}
            footer={
              <>
                <Button variant="secondary" onClick={() => setPlacing(null)}>
                  {t("cancel")}
                </Button>
                <Button variant="primary" disabled={!placingValid} onClick={place}>
                  {t("move")}
                </Button>
              </>
            }
          >
            <form
              className="flex items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                place()
              }}
            >
              <label htmlFor={`${instructionsId}-position`} className="text-body text-primary">
                {t("movePositionField")}
              </label>
              <Input
                id={`${instructionsId}-position`}
                type="number"
                inputMode="numeric"
                min={1}
                max={placingTotal}
                size="sm"
                className="w-20"
                invalid={placing !== null && !placingValid}
                value={placing?.value ?? ""}
                onChange={(event) =>
                  setPlacing((before) =>
                    before === null ? null : { ...before, value: event.target.value },
                  )
                }
              />
              <span className="text-body text-secondary">
                {t("movePositionOf", { total: placingTotal })}
              </span>
            </form>
          </Dialog>
        </>
      )}
    </InList>
  )
}

/**
 * "Select all": ticked when every row is selected, partly when some are; a click selects
 * every row, or none when all of them were. Its label starts where the rows' content does.
 */
const SelectAll = ({
  selection,
  keys,
  onToggle,
  className,
}: {
  readonly selection: Selection
  readonly keys: ReadonlyArray<string>
  readonly onToggle: () => void
  readonly className?: string | undefined
}) => {
  const t = useT(ComponentsMessages)
  const id = useId()
  return (
    <div className={cx("flex min-h-9 items-center gap-4 py-2 pr-4 pl-4", className)}>
      <Checkbox
        id={id}
        checked={selectAllState(selection.selected, keys)}
        onChange={() => {
          onToggle()
          selection.onChange(toggleAll(selection.selected, keys))
        }}
      />
      <label
        htmlFor={id}
        className="cursor-pointer text-small font-medium text-secondary select-none"
      >
        {t("selectAll")}
      </label>
    </div>
  )
}

const Group = ({
  label,
  className,
  heading,
  children,
}: {
  readonly label: string
  readonly className: string
  readonly heading?: ((id: string) => ReactNode) | undefined
  readonly children: ReactNode
}) => {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      {heading === undefined ? (
        <h3
          id={id}
          className="px-1 text-caption font-semibold tracking-wider text-tertiary uppercase"
        >
          {label}
        </h3>
      ) : (
        heading(id)
      )}
      <ul aria-labelledby={id} className={className}>
        {children}
      </ul>
    </section>
  )
}

const groupsOf = <T,>(
  items: ReadonlyArray<T>,
  groupOf: (item: T) => string,
): ReadonlyArray<readonly [string, ReadonlyArray<readonly [T, number]>]> => {
  const groups = new Map<string, Array<readonly [T, number]>>()
  items.forEach((item, index) => {
    const group = groupOf(item)
    const list = groups.get(group)
    if (list === undefined) groups.set(group, [[item, index]])
    else list.push([item, index])
  })
  return [...groups.entries()]
}

export interface RowProps {
  /** The row opens this address: its title is the link, stretched over the row. */
  readonly href?: string | undefined
  /** Before the title, in a 20 px box: a kind icon, a status icon, an avatar. */
  readonly leading?: ReactNode
  readonly title: ReactNode
  /** Right after the title: small pills ("Draft", a status). */
  readonly badges?: ReactNode
  /** A meta line, 12 px; parts of an array are joined with a dot. */
  readonly meta?: ReactNode | ReadonlyArray<ReactNode>
  /** A second meta line under the first, joined the same way (a branch, a thread count). */
  readonly details?: ReactNode | ReadonlyArray<ReactNode>
  /** Right side, always shown: a status badge, a time. */
  readonly trailing?: ReactNode
  /** Right side, revealed on hover and focus (always on touch): buttons, a menu. */
  readonly actions?: ReactNode
  /**
   * At the far right, always shown, after the mark: the row's own buttons (a next step, a menu, a
   * link elsewhere), v0's action group, outside the row's link.
   */
  readonly controls?: ReactNode
  /**
   * The mark on hover, after what stays on the right and before the buttons (v0's): a chevron for
   * a page of Daive (default when the row has an `href`), an arrow for another site, or none.
   */
  readonly chevron?: "page" | "external" | false | undefined
  /** A 2 px line on the left in the tone's color. */
  readonly tone?: Tone | undefined
  /** A row that just arrived: a short accent flash. */
  readonly flash?: boolean | undefined
  /** `single` 44 px, `double` (title and meta); default from `meta`. */
  readonly density?: "single" | "double" | undefined
  readonly selected?: boolean | undefined
  /** The row of the page I am on: a violet wash and a 3 px violet bar on its left. */
  readonly current?: boolean | undefined
  /** A click on the row when it has no `href`. */
  readonly onClick?: (() => void) | undefined
  /** Full title on hover, when it truncates. */
  readonly titleHint?: string | undefined
  readonly className?: string | undefined
}

/** The dot between the parts of a meta line, v0's: a light middle dot. */
export const Dot = () => (
  <span aria-hidden className="text-disabled">
    ·
  </span>
)

// Measured on the row's text column, not on the window: a row whose right side holds a next step
// and its buttons has less room than its neighbours, and drops these parts rather than cutting
// every word of its line ("The pipeline is to rep… · 12… · settle").
const FROM = {
  sm: "hidden @sm:contents",
  md: "hidden @md:contents",
  lg: "hidden @lg:contents",
  xl: "hidden @xl:contents",
} as const

export interface MetaPartProps {
  /** Shown only when the row's text column is this wide (24, 28, 32, 36 rem): its dot goes too. */
  readonly from: keyof typeof FROM
  readonly children: ReactNode
}

/** A part of a meta line that a narrow row drops, with the dot before it (no "· ·"). */
export const MetaPart = ({ children }: MetaPartProps) => <>{children}</>

const joined = (line: ReactNode | ReadonlyArray<ReactNode>): ReactNode =>
  Array.isArray(line) ? (
    (line as ReadonlyArray<ReactNode>)
      .filter((part) => part !== null && part !== undefined && part !== false && part !== "")
      .map((part, index) => {
        const body = (
          <>
            {index > 0 ? <Dot /> : null}
            {/* A part marked `data-keep` (a reference, a size) never shrinks, one marked
                `data-hold` (what comes next) shrinks last: the others give way first. Never a
                factor under 1: alone, it would give only that part of what is missing. */}
            <span className="min-w-0 shrink-[10] truncate has-[>[data-hold]]:shrink has-[>[data-keep]]:shrink-0">
              {part}
            </span>
          </>
        )
        return isValidElement<MetaPartProps>(part) && part.type === MetaPart ? (
          <span key={index} className={FROM[part.props.from]}>
            {body}
          </span>
        ) : (
          <Fragment key={index}>{body}</Fragment>
        )
      })
  ) : (
    <span className="min-w-0 truncate">{line}</span>
  )

// One meta line is 20 px whatever it holds, a chip (20 px there) or text: every two-line row of
// the app is 64 px, a run's as a session's.
const META =
  "mt-0.5 flex h-5 min-w-0 items-center gap-1.5 overflow-hidden text-small text-secondary [&_[data-chip]]:h-5"

/**
 * One line of a list, v0's anatomy: a 20 px leading box, the title (14 px, medium) and its pills,
 * a 12 px meta line and an optional details line, then what stays on the right, the actions on
 * hover and a chevron.
 */
export const Row = ({
  href,
  leading,
  title,
  badges,
  meta,
  details,
  trailing,
  actions,
  controls,
  chevron,
  tone,
  flash = false,
  density,
  selected = false,
  current = false,
  onClick,
  titleHint,
  className,
}: RowProps) => {
  const inList = useContext(InList)
  const double = density === undefined ? meta !== undefined : density === "double"
  const mark = chevron ?? (href !== undefined ? "page" : false)
  const Mark = mark === "external" ? ArrowUpRight : ChevronRight
  const stretched = "after:absolute after:inset-0 after:content-['']"
  const titleClass = "min-w-0 truncate text-body font-medium text-primary outline-hidden"
  return (
    <div
      data-selected={selected ? "" : undefined}
      data-current={current ? "" : undefined}
      data-row-tone={tone}
      aria-current={current ? "page" : undefined}
      className={cx(
        "group/row relative flex min-w-0 items-center gap-3 px-4 transition-colors duration-fast",
        double ? "min-h-row-double py-3" : "min-h-row py-2.5",
        // In a list, the list item paints hover, selection and tone across the whole row.
        !inList && (href !== undefined || onClick !== undefined) && "hover:bg-hover/60",
        !inList && "data-selected:bg-selected/60",
        current && "bg-selected shadow-[inset_3px_0_0] shadow-accent",
        !inList &&
          tone !== undefined &&
          cx(
            "before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full",
            TONE_EDGE[tone],
          ),
        flash && "animate-flash",
        className,
      )}
    >
      {leading === undefined ? null : (
        <span className="flex size-5 shrink-0 items-center justify-center text-secondary">
          {leading}
        </span>
      )}
      <div className="@container flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 items-center gap-2">
          {href !== undefined ? (
            <a
              href={href}
              data-row-link=""
              title={titleHint}
              tabIndex={inList ? -1 : undefined}
              className={cx(titleClass, stretched, !inList && focusRingInset)}
            >
              {title}
            </a>
          ) : onClick !== undefined ? (
            <button
              type="button"
              data-row-link=""
              title={titleHint}
              onClick={onClick}
              tabIndex={inList ? -1 : undefined}
              className={cx(titleClass, "text-left", stretched, !inList && focusRingInset)}
            >
              {title}
            </button>
          ) : (
            <span title={titleHint} className={titleClass}>
              {title}
            </span>
          )}
          {badges === undefined ? null : (
            <span className="relative z-[1] flex shrink-0 items-center gap-1.5">{badges}</span>
          )}
        </div>
        {meta === undefined ? null : <span className={META}>{joined(meta)}</span>}
        {details === undefined ? null : <span className={META}>{joined(details)}</span>}
      </div>
      {trailing === undefined ? null : (
        <span className="relative z-[1] flex shrink-0 items-center gap-2 text-small text-secondary">
          {trailing}
        </span>
      )}
      {mark === false ? null : (
        <Mark
          aria-hidden
          className={cx(
            "size-4 shrink-0 text-tertiary opacity-0 transition-opacity duration-fast",
            "group-hover/row:opacity-100 group-focus-visible/item:opacity-100",
          )}
        />
      )}
      {actions === undefined ? null : (
        <span
          className={cx(
            "relative z-[1] flex shrink-0 items-center gap-1",
            "opacity-0 transition-opacity duration-fast",
            "group-hover/row:opacity-100 group-focus-within/row:opacity-100 group-focus-within/item:opacity-100",
            "[@media(hover:none)]:opacity-100 has-[[data-state=open]]:opacity-100",
          )}
        >
          {actions}
        </span>
      )}
      {controls === undefined ? null : (
        <span className="relative z-[1] -mr-1 flex shrink-0 items-center gap-1">{controls}</span>
      )}
    </div>
  )
}
