import { issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { ConfirmDialog, Disclosure, IconButton } from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { type Cause, Exit } from "effect"
import { ArrowLeft, ArrowRight, TriangleAlert, Unlink } from "lucide-react"
import { useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Ontology, Relation, ThingRow } from "../../shared/index.ts"
import { removeRelationAtom } from "../data/knowledge.ts"
import { thingRoute } from "../model/addresses.ts"
import type { RelationGroup } from "../model/thing.ts"
import { TypeIcon, useTypeLook } from "./looks.tsx"
import { ProofView } from "./ProofView.tsx"

/** One relation: what is at its other end, its proof unfolded on demand, the way to remove it. */
export const RelationLine = ({
  relation,
  other,
  otherId,
  ontology,
}: {
  readonly relation: Relation | undefined
  readonly other: ThingRow | undefined
  readonly otherId: string
  readonly ontology: Ontology
}) => {
  const t = useT(KnowledgeMessages)
  const lookOf = useTypeLook(ontology)
  const remove = useAtomSet(removeRelationAtom, { mode: "promiseExit" })
  const [asking, setAsking] = useState(false)
  const title = other?.title ?? otherId
  return (
    <li className="flex min-w-0 flex-col gap-1 py-2">
      <div className="flex min-w-0 items-center gap-2">
        {other === undefined ? null : (
          <TypeIcon look={lookOf(other.type)} name={other.type} size={20} />
        )}
        <a
          href={hrefOf(thingRoute(otherId))}
          className="min-w-0 truncate rounded-sm text-body text-primary hover:underline"
        >
          {title}
        </a>
        {other?.label == null ? null : (
          <span className="shrink-0 font-mono text-mono-sm text-tertiary">{other.label}</span>
        )}
        {relation === undefined ? null : (
          <span className="ml-auto shrink-0">
            <IconButton
              size="sm"
              icon={Unlink}
              label={t("relation.remove", { title })}
              onClick={() => setAsking(true)}
            />
          </span>
        )}
      </div>
      {relation?.issues.map((issue, i) => (
        <p key={i} className="flex items-start gap-1.5 text-small text-waiting">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <TextView text={issueText(issue)} />
        </p>
      ))}
      {relation === undefined ? null : (
        <Disclosure title={t("proof.why")}>
          <ProofView proof={relation.proof} />
        </Disclosure>
      )}
      {relation === undefined ? null : (
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          tone="danger"
          title={t("relation.removeConfirm")}
          body={t("removeBody")}
          confirmLabel={t("remove")}
          describeError={(cause) => <TextView text={causeTextOf(cause as Cause.Cause<unknown>)} />}
          onConfirm={async () => {
            const exit = await remove({ payload: { id: relation.id } })
            if (Exit.isFailure(exit)) throw exit.cause
          }}
        />
      )}
    </li>
  )
}

/** The relations of a thing, by name, each with the way it goes. */
export const Relations = ({
  groups,
  ontology,
}: {
  readonly groups: ReadonlyArray<RelationGroup>
  readonly ontology: Ontology
}) => {
  const t = useT(KnowledgeMessages)
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {groups.map(({ name, direction, items }) => {
        const Arrow = direction === "out" ? ArrowRight : ArrowLeft
        return (
          <section
            key={`${direction}:${name}`}
            aria-label={t(direction === "out" ? "link.out" : "link.in", { name })}
            data-relations={`${direction}:${name}`}
            className="min-w-0"
          >
            <h3 className="flex min-w-0 items-center gap-1.5 text-small text-secondary">
              <Arrow aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate font-mono text-mono-sm">{name}</span>
              <span className="text-tertiary">{items.length}</span>
            </h3>
            <ul className="flex min-w-0 flex-col divide-y divide-subtle">
              {items.map(({ relation, other }) => (
                <RelationLine
                  key={relation.id}
                  relation={relation}
                  other={other}
                  otherId={direction === "out" ? relation.to : relation.from}
                  ontology={ontology}
                />
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
