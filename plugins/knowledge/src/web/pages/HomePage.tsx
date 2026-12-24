import { pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Chip,
  EmptyState,
  ErrorState,
  ListSkeleton,
  Page,
  PageHeader,
  SearchField,
  Section,
} from "@daive/sdk/ui"
import { causeTextOf, hrefOf, usePageContext, useRouteQuery } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  ChevronRight,
  Database,
  GitCompareArrows,
  Library,
  Lightbulb,
  Shapes,
  ShieldQuestion,
  TriangleAlert,
} from "lucide-react"
import type { ReactNode } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import { type Home, type Ontology, PLUGIN_ID } from "../../shared/index.ts"
import { AddMenu } from "../components/AddMenu.tsx"
import { NoOntology, Unreachable } from "../components/BasePage.tsx"
import { ConnectStep } from "../components/ConnectStep.tsx"
import { FeedingSection } from "../components/Feeding.tsx"
import { FoundThings } from "../components/FoundThings.tsx"
import { Inbox } from "../components/Inbox.tsx"
import { useTypeLook } from "../components/looks.tsx"
import { ThingRows } from "../components/ThingRows.tsx"
import { Writes } from "../components/Writes.tsx"
import { homeAtom } from "../data/knowledge.ts"
import {
  browserOf,
  ONTOLOGY_ROUTE,
  SETTINGS_ROUTE,
  THINGS_CODEC,
  THINGS_ROUTE,
  thingsRoute,
} from "../model/addresses.ts"
import { type Attention, attentionOf, countedTypes, totalOf, usableOf } from "../model/home.ts"

const LATEST = 8

const ATTENTION: Readonly<
  Record<Attention, { readonly icon: typeof GitCompareArrows; readonly href: string }>
> = {
  contradictions: { icon: GitCompareArrows, href: thingsRoute({ only: "contradictions" }) },
  misfits: { icon: TriangleAlert, href: thingsRoute({ only: "misfits" }) },
  suggestions: { icon: Lightbulb, href: ONTOLOGY_ROUTE },
}

/** What waits for me, each a way to it, then what waits for the agent. */
const Waiting = ({ home }: { readonly home: Home }) => {
  const t = useT(KnowledgeMessages)
  const waiting = attentionOf(home)
  if (waiting.length + home.inbox.length === 0) return null
  return (
    <Section title={t("attention.title")}>
      <div className="flex min-w-0 flex-col gap-2">
        {waiting.length === 0 ? null : (
          <ul className="flex min-w-0 flex-col divide-y divide-subtle">
            {waiting.map(({ what, count }) => {
              const { icon: Icon, href } = ATTENTION[what]
              return (
                <li key={what}>
                  <a
                    href={hrefOf(href)}
                    className="flex min-w-0 items-center gap-2 rounded-sm py-2 text-body text-primary hover:underline"
                  >
                    <Icon aria-hidden className="size-4 shrink-0 text-waiting" />
                    <span className="min-w-0 flex-1">{t(`attention.${what}`, { count })}</span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary" />
                  </a>
                </li>
              )
            })}
          </ul>
        )}
        <Inbox items={home.inbox} />
      </div>
    </Section>
  )
}

/** The base, once it is there and described. */
const Base = ({ home, ontology }: { readonly home: Home; readonly ontology: Ontology }) => {
  const t = useT(KnowledgeMessages)
  const lookOf = useTypeLook(ontology)
  const isEmpty = totalOf(home.counts) === 0
  return (
    <>
      {home.writesAlone ? null : (
        <Banner
          tone="info"
          icon={ShieldQuestion}
          actions={
            <Button size="sm" href={hrefOf(SETTINGS_ROUTE)}>
              {t("settings.open")}
            </Button>
          }
        >
          {t("asks", { address: home.origin })}
        </Banner>
      )}
      <ul aria-label={t("list.types")} className="flex min-w-0 flex-wrap gap-1.5">
        {countedTypes(ontology, home.counts).map(({ name, count, known }) => (
          <li key={name}>
            <Chip
              href={hrefOf(thingsRoute({ type: name }))}
              icon={known ? lookOf(name).icon : TriangleAlert}
              tint={lookOf(name).tint}
              title={known ? undefined : t("list.typeGone")}
            >
              {name} <span className="opacity-70">{count}</span>
            </Chip>
          </li>
        ))}
      </ul>
      <div className="grid min-w-0 gap-8 @[980px]:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-8">
          {isEmpty ? (
            <EmptyState
              icon={Library}
              title={t("empty.title")}
              description={t("empty.help")}
              primary={<AddMenu ontology={ontology} />}
            />
          ) : (
            <Section title={t("latest.title")} seeAll={hrefOf(THINGS_ROUTE)}>
              <ThingRows
                things={home.latest.slice(0, LATEST)}
                ontology={ontology}
                label={t("latest.title")}
              />
            </Section>
          )}
          {home.batches.length === 0 ? null : (
            <Section title={t("writes.title")} description={t("writes.help")}>
              <Writes batches={home.batches} />
            </Section>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          <Waiting home={home} />
          <FeedingSection feeding={home.feeding} />
        </div>
      </div>
      <p className="text-small text-tertiary">{t("backup")}</p>
    </>
  )
}

/** `/`: what I know, what was learned lately, what waits for me. */
export const HomePage = () => {
  const t = useT(KnowledgeMessages)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("home") },
  })
  const result = useAtomValue(homeAtom)
  const [query, update] = useRouteQuery(THINGS_CODEC)
  const home = AsyncResult.isSuccess(result) ? result.value : null
  const isConnected = home?.state._tag === "Connected"
  const ontology = isConnected ? usableOf(home.ontology) : null
  const browser = home === null ? null : browserOf(home.origin)
  const body = (): ReactNode => {
    if (AsyncResult.isFailure(result)) {
      return (
        <ErrorState
          title={t("error.home")}
          message={<TextView text={causeTextOf(result.cause)} />}
        />
      )
    }
    if (home === null) return <ListSkeleton rows={8} />
    if (home.state._tag === "NotConnected") return <ConnectStep origin={home.origin} />
    if (home.state._tag === "Unreachable") return <Unreachable home={home} />
    if (ontology === null) return <NoOntology home={home} />
    return query.words === "" ? (
      <Base home={home} ontology={ontology} />
    ) : (
      <FoundThings query={query} ontology={ontology} empty={null} />
    )
  }
  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          description={t("subtitle")}
          actions={
            home === null || home.state._tag === "NotConnected" ? undefined : (
              <>
                {browser === null || !isConnected ? null : (
                  <Button
                    size="md"
                    variant="ghost"
                    icon={Database}
                    href={browser}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("browser")}
                  </Button>
                )}
                {home.ontology.document === null ? null : (
                  <Button icon={Shapes} href={hrefOf(ONTOLOGY_ROUTE)}>
                    {t("ontology.title")}
                  </Button>
                )}
                {ontology === null ? null : <AddMenu ontology={ontology} />}
              </>
            )
          }
          toolbar={
            ontology === null ? undefined : (
              <SearchField
                pageSearch
                value={query.words}
                onChange={(words) => update((now) => ({ ...now, words }))}
                debounceMs={250}
                placeholder={t("search")}
                aria-label={t("search")}
                className="w-full max-w-[640px]"
              />
            )
          }
        />
      }
    >
      {body()}
    </Page>
  )
}
