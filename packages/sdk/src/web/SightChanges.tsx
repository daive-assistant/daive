import { CircleHelp, RotateCcw } from "lucide-react"
import type { ReactNode } from "react"
import { type Allowed, type AloneSight, sightChanges } from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { Banner, KeyValueGrid, type KeyValueGridItem } from "../ui/index.ts"
import { SdkWebMessages } from "./messages.ts"
import { hrefOf } from "./router.tsx"
import { useActionWords, usePaceWords, useValueWords } from "./SightView.tsx"

export interface SightChangesProps {
  /** My yes: what I saw, and when. */
  readonly allowed: Allowed
  /** What it would start alone now; `null`: its action is not known to Daive now. */
  readonly sight: AloneSight | null
  /** Beside the box: what I may do about it (« Let it start alone again »). */
  readonly actions?: ReactNode
  readonly className?: string | undefined
}

/**
 * Why a rule I let start alone asks me again, in a box: the day of my yes, then each thing that
 * changed since (the action edited, an input, how it gathers its events or its daily cap from what it was
 * to what it is, when, where); or that
 * its action is not known to Daive now. Nothing while it still is what I saw. Shared by the
 * Automations page and `AloneSwitch`.
 */
export const SightChanges = ({ allowed, sight, actions, className }: SightChangesProps) => {
  const t = useT(SdkWebMessages)
  const actionWords = useActionWords()
  const valueWords = useValueWords()
  const paceWords = usePaceWords()
  if (sight === null) {
    return (
      <Banner tone="warning" icon={CircleHelp} actions={actions} className={className}>
        {t("changes.actionGone")}
      </Banner>
    )
  }
  if (allowed.saw === null) return null
  const changes = sightChanges(allowed.saw, sight)
  if (changes.length === 0) return null
  const action = actionWords(sight.subject)
  const items: ReadonlyArray<KeyValueGridItem> = changes.map((change) => {
    switch (change._tag) {
      case "Action":
        return {
          key: t("changes.action"),
          value: t("changes.edited", {
            action: action.label ?? `${sight.subject.kind}:${sight.subject.name}`,
          }),
          ...(action.editor === null
            ? {}
            : {
                source: (
                  <a href={hrefOf(action.editor)} className="text-link hover:underline">
                    {t("sight.seeAction")}
                  </a>
                ),
              }),
        }
      case "Input":
        return {
          key: action.inputs.get(change.name) ?? change.name,
          value: t("changes.input", {
            before: valueWords(change.before),
            after: valueWords(change.after),
          }),
        }
      case "InputFrom": {
        const said = (field: string | null) =>
          field === null ? t("changes.none") : t("sight.fromEvent", { field })
        return {
          key: action.inputs.get(change.name) ?? change.name,
          value: t("changes.input", { before: said(change.before), after: said(change.after) }),
        }
      }
      case "Gather": {
        const side = (gather: typeof change.before) =>
          gather === null ? t("changes.eachEvent") : paceWords({ gather }).join("")
        return {
          key: t("changes.gather"),
          value: t("changes.input", { before: side(change.before), after: side(change.after) }),
        }
      }
      case "PerDay": {
        const side = (perDay: typeof change.before) =>
          perDay === null ? t("changes.commonCap") : paceWords({ perDay }).join("")
        return {
          key: t("changes.perDay"),
          value: t("changes.input", { before: side(change.before), after: side(change.after) }),
        }
      }
      default:
        return {
          key: t(change.part === "when" ? "sight.when" : "sight.where"),
          value: t(change.part === "when" ? "changes.when" : "changes.where"),
        }
    }
  })
  return (
    <Banner tone="waiting" icon={RotateCcw} actions={actions} className={className}>
      <span className="flex min-w-0 flex-col gap-2">
        <span>{t("changes.title", { date: allowed.at })}</span>
        <KeyValueGrid items={items} aria-label={t("changes.list")} />
      </span>
    </Banner>
  )
}
