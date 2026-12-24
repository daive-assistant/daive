import { useT } from "@daive/sdk/i18n/react"
import { Button, RelativeTime, Section } from "@daive/sdk/ui"
import { SessionLink } from "@daive/sdk/web"
import { Check } from "lucide-react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Ontology, Suggestion } from "../../shared/index.ts"
import { has, suggestedOf } from "../model/ontology.ts"
import { OutsideBadge } from "./looks.tsx"
import { useNames } from "./useNames.ts"

/** What the agent found no place for: a type or a relation I take in the ontology, or leave. */
export const Suggestions = ({
  suggestions,
  document,
  onTake,
  onLeave,
}: {
  readonly suggestions: ReadonlyArray<Suggestion>
  readonly document: Ontology
  readonly onTake: (suggestion: Suggestion) => void
  readonly onLeave: (suggestion: Suggestion) => void
}) => {
  const t = useT(KnowledgeMessages)
  const names = useNames()
  return suggestions.length === 0 ? null : (
    <Section title={t("suggest.title")} count={suggestions.length} description={t("suggest.help")}>
      <ul className="flex min-w-0 flex-col gap-2">
        {suggestions.map((one) => {
          const picked = suggestedOf(one)
          if (picked === null) return null
          const isThere = has(document, picked)
          return (
            <li
              key={one.id}
              data-suggestion={one.id}
              className="flex min-w-0 flex-wrap items-start justify-between gap-3 rounded-xl border border-dashed border-strong p-3"
            >
              <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-body text-primary">
                  <span className="font-mono text-mono-sm font-medium">{picked.name}</span>
                  <span className="text-small text-tertiary">
                    {picked.what === "type"
                      ? t("panel.type")
                      : t("relation.way", {
                          from: names(one.relation?.from ?? []),
                          to: names(one.relation?.to ?? []),
                        })}
                  </span>
                  <OutsideBadge proof={one} />
                </p>
                <p className="text-small text-secondary">
                  {one.type?.description ?? one.relation?.description}
                </p>
                <p className="text-small text-secondary">{t("suggest.why", { why: one.why })}</p>
                <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-small text-tertiary">
                  <RelativeTime at={one.at} />
                  {one.session === null ? null : <SessionLink session={one.session} />}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="ghost" onClick={() => onLeave(one)}>
                  {t("suggest.leave")}
                </Button>
                <Button
                  size="sm"
                  icon={Check}
                  disabledReason={isThere ? t("suggest.there") : undefined}
                  onClick={() => onTake(one)}
                >
                  {t("suggest.take")}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}
