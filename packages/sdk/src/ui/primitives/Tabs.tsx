import { Tabs as RadixTabs } from "radix-ui"
import {
  Fragment,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useMergedRefs } from "../internal/useMergedRefs.ts"
import type { LucideIcon } from "../types.ts"

export interface TabItem {
  readonly value: string
  readonly label: ReactNode
  readonly count?: number | undefined
  readonly icon?: LucideIcon | undefined
  /** The icon in a tone of its own (a pipeline's status), whether chosen or not. */
  readonly iconClassName?: string | undefined
  /** After the label, instead of the grey count: a chip that stands out, a diff's size. */
  readonly badge?: ReactNode
  /** A route tab: a link to this address instead of a panel. */
  readonly href?: string | undefined
  /** A thin vertical line before it: the core's tabs, then the plugins' (Settings). */
  readonly separatorBefore?: boolean | undefined
}

export interface TabsProps {
  readonly value: string
  readonly onChange?: ((value: string) => void) | undefined
  /** All with `href` (route tabs, a `nav` of links) or none (content tabs with `TabPanel`s). */
  readonly items: ReadonlyArray<TabItem>
  readonly orientation?: "horizontal" | "vertical" | undefined
  /** Names the tab list or the `nav`. */
  readonly "aria-label"?: string | undefined
  /** The `TabPanel`s of content tabs. */
  readonly children?: ReactNode
  readonly className?: string | undefined
}

/**
 * Content tabs (Radix: arrows move, panels follow) or route tabs (links with `aria-current`).
 * Horizontal, v0's: underlined, an icon each, the current one's line and icon violet, the line
 * sliding to it. Vertical: the look of a navigation item (Settings).
 */
export const Tabs = ({
  value,
  onChange,
  items,
  orientation = "horizontal",
  className,
  children,
  ...aria
}: TabsProps) => {
  const routes = items.some((item) => item.href !== undefined)
  if (routes) {
    return (
      <nav aria-label={aria["aria-label"]} className={className}>
        <TabStrip value={value} orientation={orientation} layout={layoutOf(items)}>
          {items.map((item) => (
            <Fragment key={item.value}>
              {item.separatorBefore === true && orientation === "horizontal" ? (
                <span aria-hidden className="mb-3.5 h-4 w-px shrink-0 self-end bg-strong" />
              ) : null}
              <a
                href={item.href}
                aria-current={item.value === value ? "page" : undefined}
                data-state={item.value === value ? "active" : "inactive"}
                data-value={item.value}
                className={tabClass(orientation)}
              >
                <TabLabel item={item} />
              </a>
            </Fragment>
          ))}
        </TabStrip>
      </nav>
    )
  }
  return (
    <RadixTabs.Root
      value={value}
      {...(onChange === undefined ? {} : { onValueChange: onChange })}
      orientation={orientation}
      className={cx(orientation === "vertical" ? "flex gap-6" : "flex flex-col gap-4", className)}
    >
      <RadixTabs.List aria-label={aria["aria-label"]} asChild>
        <TabStrip value={value} orientation={orientation} layout={layoutOf(items)}>
          {items.map((item) => (
            <RadixTabs.Trigger
              key={item.value}
              value={item.value}
              data-value={item.value}
              className={tabClass(orientation)}
            >
              <TabLabel item={item} />
            </RadixTabs.Trigger>
          ))}
        </TabStrip>
      </RadixTabs.List>
      {children}
    </RadixTabs.Root>
  )
}

/** The content of one tab: shown while its tab is current. */
export const TabPanel = ({
  value,
  children,
  className,
}: {
  readonly value: string
  readonly children: ReactNode
  readonly className?: string | undefined
}) => (
  <RadixTabs.Content value={value} className={cx("min-w-0 flex-1 outline-hidden", className)}>
    {children}
  </RadixTabs.Content>
)

/** What moves the tabs: the line is measured again when a tab comes or goes. */
const layoutOf = (items: ReadonlyArray<TabItem>) => items.map((item) => item.value).join("|")

const tabClass = (orientation: "horizontal" | "vertical") =>
  orientation === "horizontal"
    ? cx(
        "group/tab relative -mb-px inline-flex shrink-0 items-center gap-2 rounded-t-md border-b-2 border-transparent px-1 pt-1 pb-3",
        "text-body font-medium whitespace-nowrap text-secondary",
        "transition-colors duration-fast hover:border-strong hover:text-primary",
        "data-[state=active]:text-primary data-[state=active]:hover:border-transparent",
        focusRing,
      )
    : cx(
        "group/tab flex h-9 w-full items-center gap-3 rounded-lg px-3 text-body font-medium whitespace-nowrap",
        "text-secondary transition-colors duration-fast hover:bg-hover hover:text-primary",
        "data-[state=active]:bg-sunken data-[state=active]:text-primary",
        focusRing,
      )

const TabLabel = ({ item }: { readonly item: TabItem }) => {
  const Icon = item.icon
  return (
    <>
      {Icon ? (
        <Icon
          aria-hidden
          className={cx(
            "size-4 shrink-0",
            item.iconClassName ?? "text-tertiary group-data-[state=active]/tab:text-accent",
          )}
        />
      ) : null}
      <span className="truncate">{item.label}</span>
      {item.count === undefined ? null : (
        <span className="text-small font-normal text-tertiary tabular-nums">{item.count}</span>
      )}
      {item.badge === undefined ? null : item.badge}
    </>
  )
}

/**
 * The row of tabs, with the underline of the current one: measured, so that it slides from the
 * previous tab (180 ms) instead of jumping.
 */
const TabStrip = ({
  value,
  orientation,
  layout,
  children,
  ref,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  readonly value: string
  readonly orientation: "horizontal" | "vertical"
  readonly layout: string
  readonly children: ReactNode
  /** Radix's list passes its own ref through `asChild`. */
  readonly ref?: Ref<HTMLDivElement> | undefined
}) => {
  const strip = useRef<HTMLDivElement | null>(null)
  const setRefs = useMergedRefs(strip, ref)
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null)
  useLayoutEffect(() => {
    const node = strip.current
    if (node === null || orientation === "vertical") return
    const measure = () => {
      const current = [...node.querySelectorAll<HTMLElement>("[data-value]")].find(
        (tab) => tab.dataset.value === value,
      )
      setBar(current ? { left: current.offsetLeft, width: current.offsetWidth } : null)
    }
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [value, orientation, layout])
  return (
    <div
      {...rest}
      ref={setRefs}
      // A page's header sets a strip of tabs on its bottom edge, without padding.
      data-tab-strip={orientation === "horizontal" ? "" : undefined}
      className={
        orientation === "horizontal"
          ? "relative flex items-end gap-6 overflow-x-auto border-b border-default [scrollbar-width:none]"
          : "flex w-52 shrink-0 flex-col gap-0.5"
      }
    >
      {children}
      {orientation === "horizontal" && bar !== null ? (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-0 left-0 h-0.5 bg-accent transition-[transform,width] duration-base ease-out"
          style={{ width: bar.width, transform: `translateX(${bar.left}px)` }}
        />
      ) : null}
    </div>
  )
}
