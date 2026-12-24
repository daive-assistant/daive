import { issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Badge, List, RelativeTime, Row } from "@daive/sdk/ui"
import { hrefOf, navigate } from "@daive/sdk/web"
import { TriangleAlert } from "lucide-react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Ontology, ThingRow } from "../../shared/index.ts"
import { thingRoute } from "../model/addresses.ts"
import { By, OutsideBadge, TypeIcon, useTypeLook } from "./looks.tsx"

/** Things, one per row: `j` and `k` go through them, `Enter` opens one. */
export const ThingRows = ({
  things,
  ontology,
  label,
}: {
  readonly things: ReadonlyArray<ThingRow>
  readonly ontology: Ontology
  readonly label: string
}) => {
  const t = useT(KnowledgeMessages)
  const lookOf = useTypeLook(ontology)
  return (
    <List
      aria-label={label}
      items={things}
      getKey={(thing) => thing.id}
      onOpen={(thing) => navigate(thingRoute(thing.id))}
      renderRow={(thing, { focused }) => (
        <Row
          href={hrefOf(thingRoute(thing.id))}
          current={focused}
          leading={<TypeIcon look={lookOf(thing.type)} name={thing.type} />}
          title={thing.title}
          titleHint={thing.title}
          badges={
            <>
              {thing.issues.length === 0 ? null : (
                <Badge tone="waiting" icon={TriangleAlert}>
                  {t("misfit")}
                </Badge>
              )}
              <OutsideBadge proof={thing.proof} />
            </>
          }
          meta={[
            thing.type,
            ...(thing.label === null ? [] : [thing.label]),
            <By key="by" by={thing.proof.by} />,
            <RelativeTime key="at" at={thing.proof.at} />,
          ]}
          details={
            thing.issues[0] !== undefined ? (
              <TextView text={issueText(thing.issues[0])} />
            ) : (
              (thing.summary ?? undefined)
            )
          }
        />
      )}
    />
  )
}
