import { type Issue, issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, ErrorState, Page, PageHeader, PageNotFound, SkeletonText } from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import type { Cause } from "effect"
import { FileQuestion, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { EventsWebMessages } from "../messages.ts"
import { LIST } from "../model/addresses.ts"

/** The events: the way back from the page of one. */
export const useEventBreadcrumb = () => {
  const t = useT(EventsWebMessages)
  return [{ label: t("title"), href: hrefOf(LIST) }]
}

export const EventLoading = () => {
  const t = useT(EventsWebMessages)
  const title = t("editor.loading")
  return (
    <Page header={<PageHeader title={title} documentTitle={title} size="detail" />}>
      <div role="status" aria-label={title}>
        <SkeletonText lines={6} />
      </div>
    </Page>
  )
}

export const EventNotFound = ({
  why,
}: {
  readonly why: "editor.missing" | "editor.goneTitle" | "given.missing"
}) => {
  const t = useT(EventsWebMessages)
  const help = {
    "editor.missing": "editor.missingHelp",
    "editor.goneTitle": "editor.goneHelp",
    "given.missing": "given.missingHelp",
  } as const
  return (
    <PageNotFound
      title={t(why)}
      description={t(help[why])}
      icon={FileQuestion}
      breadcrumb={useEventBreadcrumb()}
      back={{ label: t("editor.back"), href: hrefOf(LIST) }}
    />
  )
}

/** They could not be read, and never were. */
export const EventsFailed = ({ cause }: { readonly cause: Cause.Cause<unknown> }) => {
  const t = useT(EventsWebMessages)
  return (
    <Page>
      <ErrorState title={t("list.error")} message={<TextView text={causeTextOf(cause)} />} />
    </Page>
  )
}

/** A file that does not read: why, where it is, and what can be done with it. */
export const BrokenEvent = ({
  issues,
  file,
  action,
  failure,
}: {
  readonly issues: ReadonlyArray<Issue>
  readonly file: string
  readonly action: ReactNode
  readonly failure: ReactNode
}) => (
  <Banner tone="danger" icon={TriangleAlert} actions={action}>
    <span className="flex min-w-0 flex-col gap-1.5">
      {issues.map((issue, index) => (
        <span key={index} className="break-words">
          <TextView text={issueText(issue)} />
        </span>
      ))}
      <code className="font-mono text-mono-sm break-all text-secondary">{file}</code>
      {failure}
    </span>
  </Banner>
)
