import type { Issue } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Badge, GraphCanvas } from "@daive/sdk/ui"
import { ArrowRight, Spline, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Ontology } from "../../shared/index.ts"
import { drawingOf, issuesOf, nodeOf, type Picked, pickedOf } from "../model/ontology.ts"
import { SHAPES, TypeIcon, useTypeLook } from "./looks.tsx"
import { useNames } from "./useNames.ts"

/** The types and the relations, drawn: a click picks one, which stands out. */
export const OntologyDrawing = ({
  ontology,
  issues,
  onPick,
}: {
  readonly ontology: Ontology
  readonly issues: ReadonlyArray<Issue>
  readonly onPick: (picked: Picked) => void
}) => {
  const t = useT(KnowledgeMessages)
  const names = useNames()
  const lookOf = useTypeLook(ontology)
  const { types, relations, edges } = drawingOf(ontology)
  const markOf = (picked: Picked) =>
    issuesOf(ontology, issues, picked).length === 0
      ? {}
      : { mark: { icon: TriangleAlert, label: t("ontology.toFix"), tone: "waiting" as const } }
  return (
    <div className="h-[26rem]">
      <GraphCanvas
        label={t("ontology.drawing")}
        onOpen={(id) => onPick(pickedOf(id))}
        nodes={[
          ...types.map(({ id, name, ofTools }) => ({
            id,
            label: name,
            shape: lookOf(name).shape,
            tint: lookOf(name).tint,
            description: t(ofTools ? "legend.tools" : "legend.mine"),
            ...markOf({ what: "type", name }),
          })),
          ...relations.map(({ id, name, from, to }) => ({
            id,
            label: name,
            shape: SHAPES.relation,
            tint: "zinc" as const,
            description: t("relation.way", { from: names(from), to: names(to) }),
            ...markOf({ what: "relation", name }),
          })),
        ]}
        edges={edges}
        legend={[
          { shape: SHAPES.mine, label: t("legend.mine") },
          { shape: SHAPES.tools, label: t("legend.tools") },
          { shape: SHAPES.relation, label: t("legend.relation") },
        ]}
      />
    </div>
  )
}

const Line = ({
  picked,
  isPicked,
  isWrong,
  onPick,
  icon,
  children,
}: {
  readonly picked: Picked
  readonly isPicked: boolean
  readonly isWrong: boolean
  readonly onPick: (picked: Picked) => void
  readonly icon: ReactNode
  readonly children: ReactNode
}) => {
  const t = useT(KnowledgeMessages)
  return (
    <li>
      <button
        type="button"
        aria-pressed={isPicked}
        data-node={nodeOf(picked)}
        onClick={() => onPick(picked)}
        className={`flex w-full min-w-0 items-start gap-2.5 rounded-md px-2 py-1.5 text-left focus-visible:outline-2 focus-visible:outline-focus ${isPicked ? "bg-selected" : "hover:bg-hover"}`}
      >
        <span className="mt-0.5 shrink-0">{icon}</span>
        <span className="flex min-w-0 flex-1 flex-col">{children}</span>
        {isWrong ? (
          <Badge tone="waiting" icon={TriangleAlert}>
            {t("ontology.toFix")}
          </Badge>
        ) : null}
      </button>
    </li>
  )
}

/** The same in words: every type, then every relation with the way it goes. */
export const OntologyList = ({
  ontology,
  issues,
  picked,
  onPick,
}: {
  readonly ontology: Ontology
  readonly issues: ReadonlyArray<Issue>
  readonly picked: Picked | null
  readonly onPick: (picked: Picked) => void
}) => {
  const t = useT(KnowledgeMessages)
  const lookOf = useTypeLook(ontology)
  const lineOf = (one: Picked) => ({
    picked: one,
    isPicked: picked !== null && nodeOf(picked) === nodeOf(one),
    isWrong: issuesOf(ontology, issues, one).length > 0,
    onPick,
  })
  return (
    <div className="grid min-w-0 gap-6 @[720px]:grid-cols-2">
      <section aria-label={t("ontology.types")} className="flex min-w-0 flex-col gap-1">
        <h3 className="px-2 text-small text-tertiary">{t("ontology.types")}</h3>
        <ul className="flex min-w-0 flex-col">
          {ontology.types.map((type) => (
            <Line
              key={type.name}
              {...lineOf({ what: "type", name: type.name })}
              icon={<TypeIcon look={lookOf(type.name)} name={type.name} size={20} />}
            >
              <span className="truncate text-body text-primary">{type.name}</span>
              <span className="text-small text-secondary">{type.description}</span>
            </Line>
          ))}
        </ul>
      </section>
      <section aria-label={t("ontology.relations")} className="flex min-w-0 flex-col gap-1">
        <h3 className="px-2 text-small text-tertiary">{t("ontology.relations")}</h3>
        {ontology.relations.length === 0 ? (
          <p className="px-2 text-small text-secondary">{t("ontology.noRelation")}</p>
        ) : (
          <ul className="flex min-w-0 flex-col">
            {ontology.relations.map((relation) => (
              <Line
                key={relation.name}
                {...lineOf({ what: "relation", name: relation.name })}
                icon={<Spline aria-hidden className="size-4 text-tertiary" />}
              >
                <span className="truncate font-mono text-mono-sm text-primary">
                  {relation.name}
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-1 text-small text-secondary">
                  {relation.from.join(", ")}
                  <ArrowRight aria-hidden className="size-3 shrink-0" />
                  {relation.to.join(", ")}
                </span>
              </Line>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
