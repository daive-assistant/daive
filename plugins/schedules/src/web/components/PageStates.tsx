import { TextView, useT } from "@daive/sdk/i18n/react"
import { ErrorState, Page, PageHeader, PageNotFound, SkeletonText } from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import type { Cause } from "effect"
import { FileQuestion } from "lucide-react"
import { ScheduleMessages } from "../../messages.ts"
import { listRoute } from "../../shared/routes.ts"

/** The way back to my schedules. */
export const useListStep = () => {
  const t = useT(ScheduleMessages)
  return { label: t("page.title"), href: hrefOf(listRoute()) }
}

export const Loading = () => {
  const t = useT(ScheduleMessages)
  const label = t("editor.loading")
  return (
    <Page header={<PageHeader title={label} documentTitle={label} size="detail" />}>
      <div role="status" aria-label={label}>
        <SkeletonText lines={6} />
      </div>
    </Page>
  )
}

export const NotFound = ({
  title,
  description,
}: {
  readonly title: string
  readonly description: string
}) => {
  const step = useListStep()
  return (
    <PageNotFound
      title={title}
      description={description}
      icon={FileQuestion}
      breadcrumb={[step]}
      back={step}
    />
  )
}

/** No schedule has the name of the address: its file may be on another branch. */
export const UnknownSchedule = ({ name }: { readonly name: string }) => {
  const t = useT(ScheduleMessages)
  return <NotFound title={t("list.unknown")} description={t("list.unknownHelp", { name })} />
}

/** What could not be read, and never was: why, and nothing else to show. */
export const Unreadable = ({ cause }: { readonly cause: Cause.Cause<unknown> }) => {
  const t = useT(ScheduleMessages)
  return (
    <Page>
      <ErrorState title={t("list.errorTitle")} message={<TextView text={causeTextOf(cause)} />} />
    </Page>
  )
}
