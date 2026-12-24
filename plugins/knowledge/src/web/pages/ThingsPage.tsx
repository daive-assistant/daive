import { pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { EmptyState, FilterButton, Page, PageHeader, SearchField } from "@daive/sdk/ui"
import { hrefOf, usePageContext, useRouteQuery } from "@daive/sdk/web"
import { GitCompareArrows, Library, TriangleAlert } from "lucide-react"
import { KnowledgeMessages } from "../../messages.ts"
import { type Home, type Ontology, PLUGIN_ID } from "../../shared/index.ts"
import { AddMenu } from "../components/AddMenu.tsx"
import { BasePage } from "../components/BasePage.tsx"
import { FoundThings } from "../components/FoundThings.tsx"
import { useTypeLook } from "../components/looks.tsx"
import { HOME_ROUTE, THINGS_CODEC } from "../model/addresses.ts"
import { countedTypes } from "../model/home.ts"

const Things = ({ home, ontology }: { readonly home: Home; readonly ontology: Ontology }) => {
  const t = useT(KnowledgeMessages)
  const lookOf = useTypeLook(ontology)
  const [asked, update] = useRouteQuery(THINGS_CODEC)
  // A search reads the whole base: it goes with none of the two lists that wait for me.
  const query = asked.words.trim() === "" ? asked : { ...asked, only: null }
  const only = (what: "contradictions" | "misfits") =>
    update((now) => ({ ...now, words: "", only: query.only === what ? null : what }))
  return (
    <Page
      header={
        <PageHeader
          title={t("list.title")}
          documentTitle={t("list.title")}
          breadcrumb={[{ label: t("title"), href: hrefOf(HOME_ROUTE) }]}
          actions={<AddMenu ontology={ontology} />}
          toolbar={
            <div className="flex min-w-0 flex-col gap-2">
              <SearchField
                pageSearch
                value={query.words}
                onChange={(words) =>
                  update((now) => ({ ...now, words, only: words.trim() === "" ? now.only : null }))
                }
                debounceMs={250}
                placeholder={t("search")}
                aria-label={t("search")}
                className="w-full max-w-[480px]"
              />
              <fieldset className="flex min-w-0 flex-wrap gap-1.5">
                <legend className="sr-only">{t("list.types")}</legend>
                {countedTypes(ontology, home.counts).map(({ name, count, known }) => (
                  <FilterButton
                    key={name}
                    label={name}
                    icon={known ? lookOf(name).icon : TriangleAlert}
                    count={count}
                    active={query.type === name}
                    hint={known ? undefined : t("list.typeGone")}
                    onClick={() =>
                      update((now) => ({ ...now, type: now.type === name ? null : name }))
                    }
                  />
                ))}
                {home.contradictions === 0 && query.only !== "contradictions" ? null : (
                  <FilterButton
                    label={t("list.contradictions")}
                    icon={GitCompareArrows}
                    count={home.contradictions}
                    active={query.only === "contradictions"}
                    onClick={() => only("contradictions")}
                  />
                )}
                {home.misfits === 0 && query.only !== "misfits" ? null : (
                  <FilterButton
                    label={t("misfit")}
                    icon={TriangleAlert}
                    count={home.misfits}
                    active={query.only === "misfits"}
                    onClick={() => only("misfits")}
                  />
                )}
              </fieldset>
            </div>
          }
        />
      }
    >
      <FoundThings
        query={query}
        ontology={ontology}
        empty={
          <EmptyState
            icon={Library}
            title={t("empty.title")}
            description={t("empty.help")}
            primary={<AddMenu ontology={ontology} />}
          />
        }
      />
    </Page>
  )
}

/** `/things?q=&type=&only=`: everything the base holds, or what a search finds in it. */
export const ThingsPage = () => {
  const t = useT(KnowledgeMessages)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("things") },
  })
  return (
    <BasePage title={t("list.title")}>
      {(home, ontology) => <Things home={home} ontology={ontology} />}
    </BasePage>
  )
}
