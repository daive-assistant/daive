import type { Compilation } from "@daive/plugin-templates/shared"
import { useT } from "@daive/sdk/i18n/react"
import { Banner, IssueList, Page, PageNotFound, Skeleton, useDocumentTitle } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { FileQuestion, TriangleAlert } from "lucide-react"
import { PagesMessages } from "../../messages.ts"
import { listRoute } from "../routes.ts"

export const Loading = ({ fill = false }: { readonly fill?: boolean }) => {
  const t = useT(PagesMessages)
  useDocumentTitle(t("page.loading"))
  return (
    <Page width={fill ? "fill" : "full"}>
      <div aria-busy className={`flex min-h-0 flex-1 flex-col gap-4 ${fill ? "p-4" : ""}`}>
        <span role="status" className="sr-only">
          {t("page.loading")}
        </span>
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    </Page>
  )
}

export const Missing = ({ draft = false }: { readonly draft?: boolean }) => {
  const t = useT(PagesMessages)
  return (
    <PageNotFound
      icon={FileQuestion}
      title={t(draft ? "draft.goneTitle" : "page.notFound")}
      description={t(draft ? "draft.goneHelp" : "page.notFoundHelp")}
      breadcrumb={[{ label: t("list.title"), href: hrefOf(listRoute()) }]}
      back={{ label: t("page.back"), href: hrefOf(listRoute()) }}
    />
  )
}

/** The view that does not compile: where, and what is said there. */
export const NotCompiled = ({
  failed,
}: {
  readonly failed: Extract<Compilation, { readonly _tag: "Failed" }>
}) => {
  const t = useT(PagesMessages)
  return (
    <Banner tone="danger" icon={TriangleAlert}>
      <span className="font-medium">{t("page.notCompiled")}</span>
      <IssueList
        issues={failed.problems.map(({ message, file, line }, at) => (
          <span key={at} className="break-words">
            {file === null ? null : (
              <code className="font-mono text-mono-sm">
                {file}
                {line === null ? "" : `:${line}`}{" "}
              </code>
            )}
            {message}
          </span>
        ))}
      />
    </Banner>
  )
}
