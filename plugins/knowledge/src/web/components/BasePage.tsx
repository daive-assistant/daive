import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, EmptyState, ErrorState, ListSkeleton, Page, PageHeader } from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { FileWarning, PenLine, Shapes, Sparkles } from "lucide-react"
import type { ReactNode } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Home, Ontology } from "../../shared/index.ts"
import { homeAtom } from "../data/knowledge.ts"
import {
  HOME_ROUTE,
  ONTOLOGY_ROUTE,
  ONTOLOGY_WITH_CLAUDE,
  SETTINGS_ROUTE,
} from "../model/addresses.ts"
import { usableOf } from "../model/home.ts"
import { ConnectStep } from "./ConnectStep.tsx"
import { FileIssues } from "./FileIssues.tsx"

/** The base does not answer: why, and where it is set. Daive asks it again by itself. */
export const Unreachable = ({ home }: { readonly home: Home }) => {
  const t = useT(KnowledgeMessages)
  return home.state._tag !== "Unreachable" ? null : (
    <ErrorState
      size="section"
      title={t("base.unreachable", { address: home.origin })}
      message={
        <>
          <TextView text={home.state.message} /> {t("base.again")}
        </>
      }
      secondary={
        <Button size="sm" href={hrefOf(SETTINGS_ROUTE)}>
          {t("settings.open")}
        </Button>
      }
    />
  )
}

/** No ontology yet, one whose file does not read, or one with problems: nothing goes without it. */
export const NoOntology = ({ home }: { readonly home: Home }) => {
  const t = useT(KnowledgeMessages)
  const { document, issues } = home.ontology
  const reads = document !== null
  return issues.length === 0 ? (
    <EmptyState
      icon={Shapes}
      size="hero"
      title={t("describe.title")}
      description={t("describe.help")}
      primary={
        <Button variant="primary" icon={Sparkles} href={hrefOf(ONTOLOGY_WITH_CLAUDE)}>
          {t("describe.withClaude")}
        </Button>
      }
      secondary={
        <Button icon={PenLine} href={hrefOf(ONTOLOGY_ROUTE)}>
          {t("describe.myself")}
        </Button>
      }
    />
  ) : (
    <EmptyState
      icon={FileWarning}
      size="section"
      title={t(reads ? "broken.problems" : "broken.title")}
      description={
        <span className="flex flex-col items-center gap-2">
          <span>{t(reads ? "broken.problemsHelp" : "broken.help")}</span>
          <FileIssues state={home.ontology} />
        </span>
      }
      primary={
        reads ? (
          <Button variant="primary" icon={PenLine} href={hrefOf(ONTOLOGY_ROUTE)}>
            {t("broken.fix")}
          </Button>
        ) : undefined
      }
    />
  )
}

/**
 * A page about what the base holds: it says what is missing first, a base that is not connected,
 * one that does not answer, no ontology, and draws its own once all of it is there.
 */
export const BasePage = ({
  title,
  children,
}: {
  readonly title: string
  readonly children: (home: Home, ontology: Ontology) => ReactNode
}): ReactNode => {
  const t = useT(KnowledgeMessages)
  const result = useAtomValue(homeAtom)
  const home = AsyncResult.isSuccess(result) ? result.value : null
  const ontology = home?.state._tag === "Connected" ? usableOf(home.ontology) : null
  if (home !== null && ontology !== null) return children(home, ontology)
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={title}
          documentTitle={title}
          breadcrumb={[{ label: t("title"), href: hrefOf(HOME_ROUTE) }]}
        />
      }
    >
      {AsyncResult.isFailure(result) ? (
        <ErrorState
          title={t("error.home")}
          message={<TextView text={causeTextOf(result.cause)} />}
        />
      ) : home === null ? (
        <ListSkeleton rows={6} />
      ) : home.state._tag === "NotConnected" ? (
        <ConnectStep origin={home.origin} />
      ) : home.state._tag === "Unreachable" ? (
        <Unreachable home={home} />
      ) : (
        <NoOntology home={home} />
      )}
    </Page>
  )
}
