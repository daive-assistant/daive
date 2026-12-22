import { issueText, type VariableEntry } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, ErrorState, Page, PageHeader, PageNotFound, SkeletonText } from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import type { Cause } from "effect"
import { FileQuestion, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { SettingsWebMessages } from "../../settings/index.ts"
import { VariablesWebMessages } from "../messages.ts"
import { LIST } from "../model/list.ts"

/** Settings, then its variables: the way back from the page of one. */
export const useVariableBreadcrumb = () => {
  const t = useT(VariablesWebMessages)
  const settings = useT(SettingsWebMessages)
  return [
    { label: settings("title"), href: hrefOf("/settings") },
    { label: t("title"), href: hrefOf(LIST) },
  ]
}

export const VariableLoading = () => {
  const t = useT(VariablesWebMessages)
  const title = t("editor.loading")
  return (
    <Page header={<PageHeader title={title} documentTitle={title} size="detail" />}>
      <div role="status" aria-label={title}>
        <SkeletonText lines={6} />
      </div>
    </Page>
  )
}

export const VariableNotFound = () => {
  const t = useT(VariablesWebMessages)
  return (
    <PageNotFound
      title={t("editor.missing")}
      description={t("editor.missingHelp")}
      icon={FileQuestion}
      breadcrumb={useVariableBreadcrumb()}
      back={{ label: t("editor.back"), href: hrefOf(LIST) }}
    />
  )
}

/** They could not be read, and never were. */
export const VariablesFailed = ({ cause }: { readonly cause: Cause.Cause<unknown> }) => {
  const t = useT(VariablesWebMessages)
  return (
    <Page>
      <ErrorState title={t("list.error")} message={<TextView text={causeTextOf(cause)} />} />
    </Page>
  )
}

/** A file of the variables' folder that is not one: why, and where it is, to fix it by hand. */
export const BrokenVariable = ({
  entry,
  action,
}: {
  readonly entry: VariableEntry
  readonly action: ReactNode
}) => {
  const t = useT(VariablesWebMessages)
  return (
    <Page
      header={
        <PageHeader
          title={entry.name}
          documentTitle={entry.name}
          size="detail"
          breadcrumb={useVariableBreadcrumb()}
          description={t("editor.broken")}
        />
      }
    >
      <Banner tone="danger" icon={TriangleAlert} actions={action}>
        <span className="flex min-w-0 flex-col gap-1.5">
          {entry.issues.map((issue, index) => (
            <span key={index} className="break-words">
              <TextView text={issueText(issue)} />
            </span>
          ))}
          <code className="font-mono text-mono-sm break-all text-secondary">{entry.file}</code>
        </span>
      </Banner>
    </Page>
  )
}
