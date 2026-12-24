import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, EmptyState, ErrorState, InlineNotice, ListSkeleton } from "@daive/sdk/ui"
import { causeTextOf, navigate } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { SearchX } from "lucide-react"
import { type ReactNode, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Ontology } from "../../shared/index.ts"
import { thingsAtom, thingsKeyOf } from "../data/knowledge.ts"
import { NO_QUERY, SETTINGS_ROUTE, THINGS_CODEC, type ThingsQuery } from "../model/addresses.ts"
import { ThingRows } from "./ThingRows.tsx"

/** What a query finds, page after page, the best first. */
const Found = ({
  query,
  ontology,
  empty,
}: {
  readonly query: ThingsQuery
  readonly ontology: Ontology
  readonly empty: ReactNode
}) => {
  const t = useT(KnowledgeMessages)
  const [pages, setPages] = useState(1)
  const result = useAtomValue(thingsAtom(thingsKeyOf(query, pages)))
  // The first pages stay while the next one is read.
  const before = useAtomValue(thingsAtom(thingsKeyOf(query, Math.max(1, pages - 1))))
  const found = AsyncResult.isSuccess(result)
    ? result.value
    : AsyncResult.isSuccess(before)
      ? before.value
      : null
  if (AsyncResult.isFailure(result)) {
    return (
      <ErrorState
        size="section"
        title={t("error.things")}
        message={<TextView text={causeTextOf(result.cause)} />}
      />
    )
  }
  if (found === null) return <ListSkeleton rows={6} />
  const isAsked = THINGS_CODEC.encode(query) !== THINGS_CODEC.encode(NO_QUERY)
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {query.words !== "" && !found.meaning ? (
        <InlineNotice
          tone="waiting"
          action={{ label: t("settings.open"), onClick: () => navigate(SETTINGS_ROUTE) }}
        >
          {t("list.wordsOnly")}
        </InlineNotice>
      ) : null}
      {found.things.length > 0 ? (
        <>
          <p role="status" className="text-small text-tertiary">
            {t("list.count", { count: found.total })}
          </p>
          <ThingRows things={found.things} ontology={ontology} label={t("list.title")} />
          {found.more ? (
            <div>
              <Button
                size="sm"
                pending={AsyncResult.isInitial(result)}
                onClick={() => setPages(pages + 1)}
              >
                {t("list.more")}
              </Button>
            </div>
          ) : null}
        </>
      ) : isAsked ? (
        <EmptyState
          icon={SearchX}
          size="section"
          title={t("list.nothing")}
          description={t(query.words === "" ? "list.nothingHere" : "list.nothingHelp")}
        />
      ) : (
        empty
      )}
    </div>
  )
}

/** Another query starts at its first page. */
export const FoundThings = (props: Parameters<typeof Found>[0]) => (
  <Found key={THINGS_CODEC.encode(props.query)} {...props} />
)
