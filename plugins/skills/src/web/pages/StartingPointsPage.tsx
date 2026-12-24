import { pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Card, Page, PageHeader } from "@daive/sdk/ui"
import { hrefOf, pluginRoute, usePageContext, useQuery } from "@daive/sdk/web"
import { ArrowRight, ScrollText } from "lucide-react"
import { SkillsMessages } from "../../messages.ts"
import { startingPoints } from "../../shared/startingPoints.ts"

/** `#/p/skills/starting-points`: the ready-made skills a new one starts from. */
export const StartingPointsPage = () => {
  usePageContext({
    owner: "skills",
    kind: "page",
    fields: { page: pageField.technical("startingPoints") },
  })
  const t = useT(SkillsMessages)
  const query = useQuery()
  const workspace = query.get("workspace")
  const hrefTo = (id: string) => {
    const search = new URLSearchParams({ start: id })
    if (workspace !== null) search.set("workspace", workspace)
    return hrefOf(`${pluginRoute("skills", "/new")}?${search.toString()}`)
  }
  return (
    <Page
      header={
        <PageHeader
          title={t("start.title")}
          documentTitle={t("start.title")}
          description={t("start.description")}
          breadcrumb={[{ label: t("page.title"), href: hrefOf(pluginRoute("skills")) }]}
        />
      }
    >
      <ul className="grid gap-3 @xl:grid-cols-2">
        {startingPoints().map((point) => (
          <li key={point.id} data-testid={`start-${point.id}`}>
            <Card className="h-full">
              <a
                href={hrefTo(point.id)}
                className="flex h-full flex-col gap-2 p-4 focus-visible:outline-2 focus-visible:outline-focus"
              >
                <span className="flex items-center gap-2 font-medium text-primary">
                  <ScrollText aria-hidden className="size-4 text-accent" />
                  <TextView text={point.label} />
                  <ArrowRight aria-hidden className="ml-auto size-4 text-tertiary" />
                </span>
                <span className="text-small text-secondary">
                  <TextView text={point.description} />
                </span>
              </a>
            </Card>
          </li>
        ))}
      </ul>
    </Page>
  )
}
