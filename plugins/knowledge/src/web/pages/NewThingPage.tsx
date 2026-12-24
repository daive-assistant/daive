import { pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, EmptyState, Page, PageHeader } from "@daive/sdk/ui"
import { hrefOf, navigate, usePageContext, useQuery } from "@daive/sdk/web"
import { Shapes } from "lucide-react"
import { KnowledgeMessages } from "../../messages.ts"
import { type Ontology, PLUGIN_ID } from "../../shared/index.ts"
import { BasePage } from "../components/BasePage.tsx"
import { ThingForm } from "../components/ThingForm.tsx"
import { HOME_ROUTE, ONTOLOGY_ROUTE, thingRoute } from "../model/addresses.ts"
import { mineOf, NEW_THING } from "../model/thing.ts"

const NewThing = ({ ontology }: { readonly ontology: Ontology }) => {
  const t = useT(KnowledgeMessages)
  const asked = useQuery().get("type")
  const types = mineOf(ontology)
  const type = types.find((one) => one.name === asked) ?? types[0]
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={t("new.title")}
          documentTitle={t("new.title")}
          description={t("new.help")}
          breadcrumb={[{ label: t("title"), href: hrefOf(HOME_ROUTE) }]}
        />
      }
    >
      {type === undefined ? (
        <EmptyState
          icon={Shapes}
          title={t("new.noType")}
          description={t("new.noTypeHelp")}
          primary={
            <Button variant="primary" href={hrefOf(ONTOLOGY_ROUTE)}>
              {t("ontology.title")}
            </Button>
          }
        />
      ) : (
        <ThingForm
          key={type.name}
          id={null}
          place={`new:${type.name}`}
          ontology={ontology}
          initial={NEW_THING(type.name)}
          version={null}
          takesOver={false}
          onSaved={(id) => navigate(thingRoute(id), { replace: true })}
          onClose={() => navigate(HOME_ROUTE)}
        />
      )}
    </Page>
  )
}

/** `/new?type=`: a thing I write myself, drawn from the fields of its type. */
export const NewThingPage = () => {
  const t = useT(KnowledgeMessages)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("new thing") },
  })
  return (
    <BasePage title={t("new.title")}>{(_, ontology) => <NewThing ontology={ontology} />}</BasePage>
  )
}
