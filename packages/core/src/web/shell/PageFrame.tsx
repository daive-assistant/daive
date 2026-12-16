import type { Text } from "@daive/sdk/i18n"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  DocumentTitleContext,
  ErrorState,
  ListSkeleton,
  PageNotFound,
  SkeletonHeader,
} from "@daive/sdk/ui"
import { RotateCw } from "lucide-react"
import { Component, type ReactNode, Suspense, useLayoutEffect } from "react"
import { ShellMessages } from "../messages.ts"

const formatTitle = (page: string) => `${page} · Daive`

/** While a page's chunk loads, or a plugin's web side: its header and a list. */
export const PageLoading = () => (
  <div className="flex flex-col gap-8 px-5 pt-8 sm:px-8 lg:px-12 lg:pt-12">
    <SkeletonHeader />
    <ListSkeleton rows={4} />
  </div>
)

/** The page of a route Daive does not know, or of a plugin's page it does not have. */
export const NotFound = () => {
  const t = useT(ShellMessages)
  return (
    <PageNotFound
      title={t("notFoundTitle")}
      description={t("notFoundDescription")}
      back={{ label: t("notFoundBack"), href: "#/plugins" }}
    />
  )
}

/** A page that failed while rendering: what failed, why, and how to start again. */
const PageFailed = ({ error }: { readonly error: unknown }) => {
  const t = useT(ShellMessages)
  return (
    <div className="px-5 pt-8 sm:px-8 lg:px-12">
      <ErrorState
        size="page"
        title={t("pageFailed")}
        message={t("pageFailedHelp")}
        detail={error instanceof Error ? error.message : String(error)}
        secondary={
          <Button size="sm" icon={RotateCw} onClick={() => window.location.reload()}>
            {t("reload")}
          </Button>
        }
      />
    </div>
  )
}

interface BoundaryState {
  readonly failed: { readonly error: unknown } | null
}

/**
 * Keeps a page that throws inside its frame: the sidebar and the other pages stay usable. The
 * router gives each page its own frame (`key`), so another page starts clean.
 */
class PageBoundary extends Component<{ readonly children: ReactNode }, BoundaryState> {
  override state: BoundaryState = { failed: null }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { failed: { error } }
  }

  override componentDidCatch(error: unknown) {
    console.error(error)
  }

  override render() {
    return this.state.failed === null ? (
      this.props.children
    ) : (
      <PageFailed error={this.state.failed.error} />
    )
  }
}

/**
 * The frame of every page, the core's and the plugins': the window's title ("Plugins · Daive")
 * until the page's own header sets one, a skeleton while the page's chunk loads, its failure kept
 * inside the frame, and the layout: `scroll`, the frame scrolls; `fill`, the page's panes manage
 * their own.
 */
export const PageFrame = ({
  title,
  layout = "scroll",
  children,
}: {
  readonly title: Text
  readonly layout?: "scroll" | "fill" | undefined
  readonly children: ReactNode
}) => {
  const text = useText()
  const fallback = text(title)
  // Before the page's own effects, so that its header's title wins.
  useLayoutEffect(() => {
    document.title = formatTitle(fallback)
  }, [fallback])
  return (
    <DocumentTitleContext value={formatTitle}>
      <div
        className={
          layout === "fill" ? "relative h-full overflow-clip" : "relative h-full overflow-y-auto"
        }
      >
        <PageBoundary>
          <Suspense fallback={<PageLoading />}>{children}</Suspense>
        </PageBoundary>
      </div>
    </DocumentTitleContext>
  )
}
