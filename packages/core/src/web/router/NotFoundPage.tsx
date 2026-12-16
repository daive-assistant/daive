import { pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, DocumentTitleContext, EmptyState, Page } from "@daive/sdk/ui"
import { hrefOf, usePageContext, usePath } from "@daive/sdk/web"
import { MapPinOff } from "lucide-react"
import { useContext, useEffect } from "react"
import { ShellMessages } from "../messages.ts"

/** Sets the window's title the way the frame formats it, for a page without a header. */
const DocumentTitle = ({ title }: { readonly title: string }) => {
  const format = useContext(DocumentTitleContext)
  useEffect(() => {
    document.title = format(title)
  }, [format, title])
  return null
}

/** Any route nothing declares: where I asked to go, and two ways back. */
export const NotFoundPage = () => {
  usePageContext({ owner: "core", kind: "page", fields: { page: pageField.technical("notFound") } })
  const t = useT(ShellMessages)
  const path = usePath()
  // In the middle of the card, both ways: nothing else is on the page.
  return (
    <Page width="fill">
      <DocumentTitle title={t("notFoundTitle")} />
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-8">
        <div className="w-full max-w-[560px]">
          <EmptyState
            icon={MapPinOff}
            size="hero"
            titleAs="h1"
            title={t("notFoundTitle")}
            description={
              <>
                {t("notFoundDescription")}
                <span className="mt-2 block font-mono text-small break-all text-tertiary">
                  {t("notFoundPath", { path: `#${path}` })}
                </span>
              </>
            }
            primary={
              <Button variant="primary" href={hrefOf("/")}>
                {t("goHome")}
              </Button>
            }
            secondary={
              <Button variant="secondary" href={hrefOf("/plugins")}>
                {t("seePlugins")}
              </Button>
            }
          />
        </div>
      </div>
    </Page>
  )
}
