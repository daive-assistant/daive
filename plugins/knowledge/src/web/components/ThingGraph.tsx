import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Disclosure,
  GraphCanvas,
  InlineNotice,
  SegmentedControl,
  SkeletonText,
} from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { TriangleAlert } from "lucide-react"
import { type ReactNode, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Graph, Ontology } from "../../shared/index.ts"
import { aroundAtom, aroundKeyOf } from "../data/knowledge.ts"
import { thingRoute } from "../model/addresses.ts"
import { SHAPES, useTypeLook } from "./looks.tsx"

const LINK = "rounded-sm text-primary hover:underline"

/** What the drawing says, in words: every relation, each end a link. */
const InWords = ({ graph }: { readonly graph: Graph }) => {
  const t = useT(KnowledgeMessages)
  const end = (id: string): ReactNode => (
    <a href={hrefOf(thingRoute(id))} className={LINK}>
      {graph.things.find((one) => one.id === id)?.title ?? id}
    </a>
  )
  return (
    <ul aria-label={t("graph.list")} className="flex flex-col gap-1.5 text-small text-secondary">
      {graph.relations.map((one) => (
        <li key={one.id}>
          {end(one.from)} <span className="font-mono text-mono-sm">{one.name}</span> {end(one.to)}
        </li>
      ))}
    </ul>
  )
}

/**
 * What is around a thing, drawn: a click on another draws what is around it instead, without
 * leaving the page. The same is said in words under it.
 */
export const ThingGraph = ({
  id,
  ontology,
}: {
  readonly id: string
  readonly ontology: Ontology
}) => {
  const t = useT(KnowledgeMessages)
  const lookOf = useTypeLook(ontology)
  const [centre, setCentre] = useState(id)
  const [steps, setSteps] = useState<1 | 2>(1)
  const result = useAtomValue(aroundAtom(aroundKeyOf(centre, steps)))
  const graph = AsyncResult.isSuccess(result) ? result.value : null
  const middle = graph?.things.find((one) => one.id === centre)
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <SegmentedControl<"1" | "2">
          size="sm"
          aria-label={t("graph.steps")}
          value={steps === 1 ? "1" : "2"}
          onChange={(next) => setSteps(next === "1" ? 1 : 2)}
          options={[
            { value: "1", label: t("graph.one") },
            { value: "2", label: t("graph.two") },
          ]}
        />
        {centre === id ? null : (
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setCentre(id)}>
              {t("graph.back")}
            </Button>
            <Button size="sm" href={hrefOf(thingRoute(centre))}>
              {t("graph.open")}
            </Button>
          </span>
        )}
      </div>
      {AsyncResult.isFailure(result) ? (
        <InlineNotice tone="danger">
          <TextView text={causeTextOf(result.cause)} />
        </InlineNotice>
      ) : graph === null ? (
        <SkeletonText lines={6} />
      ) : (
        <>
          <p role="status" className="sr-only">
            {middle === undefined ? null : t("graph.around", { title: middle.title })}
          </p>
          <div className="h-80">
            <GraphCanvas
              label={t("graph.label")}
              focus={centre}
              depth={steps}
              onOpen={setCentre}
              nodes={graph.things.map((one) => {
                const look = lookOf(one.type)
                return {
                  id: one.id,
                  label: one.title,
                  shape: look.shape,
                  tint: look.tint,
                  description: one.type,
                  ...(one.issues.length === 0
                    ? {}
                    : {
                        mark: { icon: TriangleAlert, label: t("misfit"), tone: "waiting" as const },
                      }),
                }
              })}
              edges={graph.relations.map(({ from, to }) => ({ source: from, target: to }))}
              legend={[
                { shape: SHAPES.mine, label: t("legend.mine") },
                { shape: SHAPES.tools, label: t("legend.tools") },
              ]}
            />
          </div>
          {graph.cut ? <p className="text-small text-tertiary">{t("graph.cut")}</p> : null}
          {graph.relations.length === 0 ? null : (
            <Disclosure title={t("graph.list")}>
              <InWords graph={graph} />
            </Disclosure>
          )}
        </>
      )}
    </div>
  )
}
