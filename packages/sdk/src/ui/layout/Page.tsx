import { ArrowLeft, ArrowRight } from "lucide-react"
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Pill } from "../primitives/Badge.tsx"

/** A page always takes the whole width of its panel: none stops at a reading width. */
const WIDTHS = {
  full: "w-full",
  fill: "",
} as const

/** v0's page padding: 20, 32, then 48 px from 1024 px of window. */
const PADDING_X = "px-5 sm:px-8 lg:px-12"

/** The page's width, for its header's content to line up with the page's. */
const PageWidth = createContext<keyof typeof WIDTHS>("full")

export interface PageProps {
  /**
   * `full` fills the panel with the page's padding and scroll; `fill` has no padding and no page
   * scroll: its panes manage their own. Both take the panel's whole width.
   */
  readonly width?: keyof typeof WIDTHS | undefined
  /** A `PageHeader`. */
  readonly header?: ReactNode
  /**
   * A column on the right once the page's panel holds a 600 px body beside it (1000 px: a 1280 px
   * window with the sidebar), 320 px wide, 340 px from a 1200 px panel; below, it moves under the
   * content.
   */
  readonly aside?: ReactNode
  /**
   * Below 1000 px, the aside comes before the content, its parts side by side from 700 px: what
   * the page is about at a glance (a workspace's git), not under everything.
   */
  readonly asideFirst?: boolean | undefined
  readonly children: ReactNode
  readonly className?: string | undefined
}

/** The frame of a page in the main panel. */
export const Page = ({
  width = "full",
  header,
  aside,
  asideFirst = false,
  children,
  className,
}: PageProps) => {
  // The height of the frame the page scrolls in, for what sticks in it and must fit (an author's
  // panel beside a list): `--page-frame-height` on the page, followed as the window changes.
  const root = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const node = root.current
    const frame = node?.parentElement
    if (node == null || frame == null || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() =>
      node.style.setProperty("--page-frame-height", `${frame.clientHeight}px`),
    )
    observer.observe(frame)
    return () => {
      observer.disconnect()
      node.style.removeProperty("--page-frame-height")
    }
  }, [width])
  if (width === "fill") {
    return (
      <PageWidth value={width}>
        <div className={cx("flex h-full min-h-0 flex-col", className)}>
          {header}
          <div className="flex min-h-0 flex-1">{children}</div>
        </div>
      </PageWidth>
    )
  }
  return (
    <PageWidth value={width}>
      {/* The header is a direct child: its sticky box needs the whole page's height. */}
      <div ref={root} className={cx("@container flex min-h-full flex-col", className)}>
        {header}
        <div className={cx(PADDING_X, "pt-8 pb-12", WIDTHS[width])}>
          {aside === undefined ? (
            <div className="flex min-w-0 flex-col gap-10">{children}</div>
          ) : (
            <div className="flex flex-col gap-8 @[1000px]:flex-row @[1000px]:items-start">
              <div className="flex min-w-0 flex-1 flex-col gap-10">{children}</div>
              <aside
                className={cx(
                  "flex w-full shrink-0 flex-col gap-6 @[1000px]:sticky @[1000px]:top-24 @[1000px]:w-[320px] @[1200px]:w-[340px]",
                  // `items-start` aligns the grid's two columns at the top; back in a column from
                  // 1000 px, `items-stretch` holds its parts to the aside's width (I-1).
                  asideFirst &&
                    "-order-1 @[700px]:grid @[700px]:grid-cols-2 @[700px]:items-start @[1000px]:order-none @[1000px]:flex @[1000px]:items-stretch",
                )}
              >
                {aside}
              </aside>
            </div>
          )}
        </div>
      </div>
    </PageWidth>
  )
}

/**
 * How a page's title becomes the window's: the app gives it ("(3) Sessions · Daive" with what
 * waits for me); without it, "<title> · Daive".
 */
export const DocumentTitleContext = createContext<(title: string) => string>(
  (title) => `${title} · Daive`,
)

/**
 * What the frame of a page shows beside its title, whatever the page draws: the app gives it
 * around a plugin's pages (its "Experimental"), and `PageHeader` shows it after the title's
 * status and chips. Nothing without it.
 */
export const PageMarkContext = createContext<ReactNode>(null)

/** Sets the window's title to `title`, as the app formats it: what `PageHeader` does. */
export const useDocumentTitle = (title: string) => {
  const format = useContext(DocumentTitleContext)
  useEffect(() => {
    document.title = format(title)
  }, [title, format])
}

/** A step back up, v0's "← Sessions / Session": where a detail page sits. */
export type BreadcrumbStep = { readonly label: ReactNode; readonly href: string }

/** The way back from a detail page ("← Merge requests"), as `PageHeader` shows it. */
export const Breadcrumb = ({ steps }: { readonly steps: ReadonlyArray<BreadcrumbStep> }) => {
  const t = useT(ComponentsMessages)
  return (
    <nav
      aria-label={t("breadcrumb")}
      className="flex items-center gap-1.5 text-body text-secondary"
    >
      <ArrowLeft aria-hidden className="size-4 shrink-0" />
      {steps.map((step, index) => (
        <span key={step.href} className="flex items-center gap-1.5">
          {index > 0 ? (
            <span aria-hidden className="text-disabled">
              /
            </span>
          ) : null}
          <a
            href={step.href}
            className={cx("rounded-sm transition-colors hover:text-primary", focusRing)}
          >
            {step.label}
          </a>
        </span>
      ))}
    </nav>
  )
}

export interface PageHeaderProps {
  readonly title: ReactNode
  /** The window's title, plain text. */
  readonly documentTitle: string
  /** `index` (lists, Home, Settings) or `detail` (one thing): both v0's 24 px semibold title. */
  readonly size?: "index" | "detail" | undefined
  /** Detail pages: where it sits ("Sessions /"). */
  readonly breadcrumb?: ReadonlyArray<BreadcrumbStep>
  /** v0's tile left of the title and its description: a 36 px `KindIcon`. */
  readonly leading?: ReactNode
  /** A status badge next to the title. */
  readonly status?: ReactNode
  /** Chips next to the title (a branch, a workspace). */
  readonly chips?: ReactNode
  /** One or two lines under the title; hidden once the header sticks. */
  readonly description?: ReactNode
  /** Buttons on the right, the primary last; at most one primary. */
  readonly actions?: ReactNode
  /** A `HelpLink`, right-most. */
  readonly help?: ReactNode
  /** Tabs or filters, a row under the title; a horizontal `Tabs` sits on the header's edge. */
  readonly toolbar?: ReactNode
  readonly sticky?: boolean | undefined
}

/**
 * The header of a page, v0's: a back link ("← Sessions"), the title (the page's only `h1`,
 * 24 px semibold) with its status, one line of description, the actions on the right, a
 * toolbar under it. On a narrow page the actions go under the title. Sticky at the top of the scroll; once stuck it gains a line and drops its
 * description.
 */
export const PageHeader = ({
  title,
  documentTitle,
  size = "index",
  breadcrumb,
  leading,
  status,
  chips,
  description,
  actions,
  help,
  toolbar,
  sticky = true,
}: PageHeaderProps) => {
  useDocumentTitle(documentTitle)
  const sentinel = useRef<HTMLDivElement | null>(null)
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    const node = sentinel.current
    if (!sticky || node === null || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(([entry]) =>
      setStuck(entry?.isIntersecting === false),
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [sticky])
  // Its height, for what sticks under it (a list's views column): `--page-header-height` on the
  // page, followed as it changes (it loses its description once stuck).
  const box = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const node = box.current
    const page = node?.parentElement
    if (!sticky || node == null || page == null || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() =>
      page.style.setProperty("--page-header-height", `${node.offsetHeight}px`),
    )
    observer.observe(node)
    return () => {
      observer.disconnect()
      page.style.removeProperty("--page-header-height")
    }
  }, [sticky])
  const titleId = useId()
  const width = useContext(PageWidth)
  const mark = useContext(PageMarkContext)
  const _t = useT(ComponentsMessages)
  const quiet = sticky && stuck
  return (
    <>
      <div ref={sentinel} aria-hidden className="h-px shrink-0" />
      <header
        ref={box}
        data-stuck={quiet ? "" : undefined}
        className={cx(
          "-mt-px border-b border-transparent bg-surface transition-[border-color] duration-base",
          sticky && "sticky top-0 z-20 data-stuck:border-subtle",
        )}
      >
        <div
          className={cx(
            "flex flex-col gap-3",
            width === "fill" ? "px-5 lg:px-6" : cx(PADDING_X, WIDTHS[width]),
            // The room of what the app floats in that corner; from 1024 px, the header's own
            // padding is enough until it sticks.
            width === "fill"
              ? "page-corner-5 lg:page-corner-6"
              : cx("page-corner-5 sm:page-corner-8", quiet && "lg:page-corner-12"),
            quiet ? "pt-3" : width === "fill" ? "pt-5" : "pt-8 lg:pt-12",
            // Room under the last row, a toolbar of controls too (I-4); none under a tab strip,
            // whose line is the header's edge.
            quiet ? "pb-3" : width === "fill" ? "pb-4" : "pb-0",
            "has-[[data-tab-strip]]:pb-0",
            "transition-[padding] duration-base ease-out",
          )}
        >
          {breadcrumb === undefined || breadcrumb.length === 0 ? null : (
            <Breadcrumb steps={breadcrumb} />
          )}
          {/* The title keeps 192 px: with less left beside them, the actions go under it. */}
          <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-3">
            <div className="flex min-w-0 flex-1 basis-48 items-start gap-4">
              {leading === undefined ? null : <div className="shrink-0 pt-0.5">{leading}</div>}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <h1
                    id={titleId}
                    data-size={size}
                    className="min-w-0 truncate text-display text-primary"
                  >
                    {title}
                  </h1>
                  {status}
                  {chips === undefined ? null : (
                    <div className="flex flex-wrap items-center gap-1.5">{chips}</div>
                  )}
                  {mark}
                </div>
                {description === undefined ? null : (
                  <div
                    className={cx(
                      "grid transition-[grid-template-rows,opacity] duration-base ease-out",
                      quiet ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr] opacity-100",
                    )}
                  >
                    <div className="line-clamp-2 max-w-[80ch] overflow-hidden text-body text-secondary">
                      {description}
                    </div>
                  </div>
                )}
              </div>
            </div>
            {actions === undefined && help === undefined ? null : (
              <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2 pt-0.5">
                {actions}
                {help}
              </div>
            )}
          </div>
          {toolbar === undefined ? null : (
            <div className="flex min-w-0 flex-wrap items-end gap-2 pt-3">{toolbar}</div>
          )}
        </div>
      </header>
    </>
  )
}

export interface SectionProps {
  readonly title: ReactNode
  /** A count after the title, in v0's grey pill. */
  readonly count?: number | undefined
  readonly description?: ReactNode
  /** Buttons on the right of the title. */
  readonly actions?: ReactNode
  /** "See all →", on the right: the page that lists it all. */
  readonly seeAll?: string | undefined
  readonly help?: ReactNode
  readonly children: ReactNode
  readonly className?: string | undefined
}

/** A part of a page: `<section>` named by its `h2`. Sections are 40 px apart. */
export const Section = ({
  title,
  count,
  description,
  actions,
  seeAll,
  help,
  children,
  className,
}: SectionProps) => {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={cx("flex min-w-0 flex-col gap-3", className)}>
      <SectionHeader
        id={titleId}
        title={title}
        count={count}
        description={description}
        actions={
          actions === undefined && help === undefined && seeAll === undefined ? undefined : (
            <>
              {actions}
              {seeAll === undefined ? null : <SeeAll href={seeAll} />}
              {help}
            </>
          )
        }
      />
      {children}
    </section>
  )
}

export interface SectionHeaderProps {
  /** The `h2`'s id, for the section's `aria-labelledby`. */
  readonly id?: string | undefined
  readonly title: ReactNode
  readonly count?: number | undefined
  readonly description?: ReactNode
  /** On the right: a `SeeAll`, a button. */
  readonly actions?: ReactNode
  readonly className?: string | undefined
}

/** v0's section title: 14 px semibold, its count in a grey pill, its action on the right. */
export const SectionHeader = ({
  id,
  title,
  count,
  description,
  actions,
  className,
}: SectionHeaderProps) => (
  <div className={cx("flex min-h-7 items-center justify-between gap-3", className)}>
    <div className="flex min-w-0 flex-col gap-0.5">
      <h2 id={id} className="flex items-center gap-2 text-heading font-semibold text-primary">
        {title}
        {count === undefined ? null : <Pill>{count}</Pill>}
      </h2>
      {description === undefined ? null : (
        <p className="text-small text-secondary">{description}</p>
      )}
    </div>
    {actions === undefined ? null : (
      <div className="flex shrink-0 items-center gap-3">{actions}</div>
    )}
  </div>
)

/** "See all →": a small violet link whose arrow moves on hover. */
export const SeeAll = ({
  href,
  children,
}: {
  readonly href: string
  readonly children?: ReactNode
}) => {
  const t = useT(ComponentsMessages)
  return (
    <a
      href={href}
      className={cx(
        "inline-flex items-center gap-1 rounded-sm text-small font-medium text-accent",
        "transition-[gap,color] duration-fast hover:gap-1.5 hover:text-primary-hover",
        focusRing,
      )}
    >
      {children ?? t("seeAll")}
      <ArrowRight aria-hidden className="size-3" />
    </a>
  )
}
