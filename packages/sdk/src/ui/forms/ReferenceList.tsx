import { type KeyboardEvent, type ReactNode, useId, useMemo, useState } from "react"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { TINT } from "../primitives/tones.ts"
import type { LucideIcon, Tint } from "../types.ts"
import { filterReferenceGroups } from "./references.ts"

/** A value the field can insert, by its path (`nodes.read.title`). */
export interface ReferenceItem {
  readonly path: string
  /** Shown instead of the last part of the path. */
  readonly label?: string | undefined
  /** Its type in words ("Text", "List of numbers"), shown on the right. */
  readonly type?: string | undefined
}

/** The values of one source: the launch, a node, the memory. */
export interface ReferenceGroup {
  readonly id: string
  readonly label: string
  readonly icon?: LucideIcon | undefined
  readonly tint?: Tint | undefined
  /** A word beside the label ("Linked", the node it comes after). */
  readonly badge?: string | undefined
  readonly items: ReadonlyArray<ReferenceItem>
}

/** What a field that completes references gets: the list, its keys, and what ties them for a screen reader. */
export interface ReferenceListControl {
  readonly list: ReactNode
  /** Hands a key over from the field: `true` when the list took it. */
  readonly onKey: (event: KeyboardEvent) => boolean
  readonly owns: {
    readonly "aria-controls": string
    readonly "aria-activedescendant": string
  }
}

/**
 * The list of what can be referenced, filtered by `query` (`null` while it is closed): the arrows
 * move in it, Enter and Tab pick, Escape leaves. The field that shows it keeps the focus.
 */
export const useReferenceList = ({
  groups,
  query,
  onPick,
  onLeave,
}: {
  readonly groups: ReadonlyArray<ReferenceGroup>
  readonly query: string | null
  readonly onPick: (path: string) => void
  readonly onLeave: () => void
}): ReferenceListControl => {
  const t = useT(ComponentsMessages)
  const id = useId()
  // Another word typed starts again from the first.
  const [active, setActive] = useState<{ readonly query: string | null; readonly at: number }>({
    query,
    at: 0,
  })
  const found = useMemo(
    () => (query === null ? [] : filterReferenceGroups(groups, query)),
    [groups, query],
  )
  const paths = found.flatMap((group) => group.items.map((item) => item.path))
  const index = Math.max(0, Math.min(active.query === query ? active.at : 0, paths.length - 1))

  const onKey = (event: KeyboardEvent) => {
    const move = ({ ArrowDown: 1, ArrowUp: -1 } as Record<string, number>)[event.key]
    if (move !== undefined) {
      event.preventDefault()
      if (paths.length > 0) setActive({ query, at: (index + move + paths.length) % paths.length })
      return true
    }
    const path = paths[index]
    if ((event.key === "Enter" || event.key === "Tab") && path !== undefined) {
      event.preventDefault()
      onPick(path)
      return true
    }
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onLeave()
      return true
    }
    return false
  }

  let position = 0
  const numbered = found.map((group) => ({
    group,
    items: group.items.map((item) => ({ item, position: position++ })),
  }))

  const list = (
    <div
      id={id}
      role="listbox"
      aria-label={t("refsInsert")}
      className="min-h-0 flex-1 overflow-y-auto p-1.5"
    >
      {numbered.map(({ group, items }) => {
        const Icon = group.icon
        return (
          // biome-ignore lint/a11y/useSemanticElements: a group of options of the listbox, where a fieldset has no place.
          <section key={group.id} role="group" aria-label={group.label} className="pb-1">
            <h4 className="flex items-center gap-1.5 px-1.5 pt-1.5 pb-1 text-caption font-semibold text-secondary">
              {Icon === undefined ? null : (
                <span
                  className={cx(
                    "flex size-4 shrink-0 items-center justify-center rounded [&>svg]:size-2.5",
                    TINT[group.tint ?? "zinc"],
                  )}
                >
                  <Icon aria-hidden />
                </span>
              )}
              <span className="truncate">{group.label}</span>
              {group.badge === undefined ? null : (
                <span className="rounded bg-accent-soft px-1 text-caption font-medium text-accent">
                  {group.badge}
                </span>
              )}
            </h4>
            {items.map(({ item, position: at }) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard goes through the field
              <div
                key={item.path}
                id={`${id}-${at}`}
                role="option"
                tabIndex={-1}
                aria-selected={at === index}
                data-index={at}
                onMouseMove={() => setActive({ query, at })}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onPick(item.path)}
                className={cx(
                  "flex cursor-pointer items-baseline gap-2 rounded-md py-1 pr-2 pl-7",
                  at === index && "bg-selected",
                )}
              >
                <span className="shrink-0 font-mono text-mono-sm text-primary">
                  {item.label ?? item.path.split(".").at(-1) ?? item.path}
                </span>
                {item.type === undefined ? null : (
                  <span className="truncate text-caption text-tertiary">{item.type}</span>
                )}
                {item.path.includes(".") ? (
                  <span className="ml-auto truncate font-mono text-caption text-tertiary">
                    {item.path}
                  </span>
                ) : null}
              </div>
            ))}
          </section>
        )
      })}
      {found.length === 0 && (
        <p className="px-3 py-4 text-center text-small text-secondary">{t("refsNone")}</p>
      )}
    </div>
  )
  return {
    list,
    onKey,
    owns: { "aria-controls": id, "aria-activedescendant": `${id}-${index}` },
  }
}
