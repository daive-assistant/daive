import { type NextStepLook, nextStep, type TargetRef } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { actionIconOf, Button, Tooltip } from "@daive/sdk/ui"
import { AsyncResult } from "effect/reactivity"
import type { ReactNode } from "react"
import { launch } from "../data/launchStore.ts"
import { useMenuContext, useWatchedTargets } from "../data/useCatalog.ts"
import { CatalogWebMessages } from "../messages.ts"
import { needTexts } from "../model/launchModel.ts"
import { blockedNextStep, menuOf, nextStepLookOf, recommendationOf } from "../model/menuModel.ts"

/** The button's icon, unless it shows its label alone. */
const iconOf = (look: NextStepLook) =>
  look.display === "label" ? undefined : actionIconOf(look.icon)

/** A square button for an icon alone. */
const shapeOf = (look: NextStepLook) =>
  look.display === "icon" ? "h-8 w-8 rounded-lg px-0" : "h-8 rounded-lg"

/**
 * The button's label, cut at 176 px: none for an icon alone, always for a label alone, else
 * hidden on a narrow window, where the icon stays.
 */
const faceOf = (look: NextStepLook, label: ReactNode) =>
  look.display === "icon" ? null : (
    <span
      className={
        look.display === "label" ? "max-w-44 truncate" : "hidden max-w-44 truncate sm:inline"
      }
    >
      {label}
    </span>
  )

/**
 * `Host.NextStepButton`: the first recommended action of a target as a 32 px button in its color
 * (violet unless the action chose another) with its icon (▶ unless the action chose one) and its
 * label, or one of them alone if the action chose so (`ButtonLook.display`); its tooltip gives the
 * action's name when the label is another or hidden, says at which stage it is recommended and
 * what else is. When the action recommended at its stage cannot run (no workspace follows the
 * project), it shows greyed with why in its tooltip, rather than nothing. Nothing when no action
 * is recommended. It opens the same dialog as the menu.
 */
export const NextStepButton = ({ target }: { readonly target: TargetRef }) => {
  const t = useT(CatalogWebMessages)
  const show = useText()
  const f = useFormatters()
  const catalog = useMenuContext()
  const lookups = useWatchedTargets([target])
  if (catalog === null || !AsyncResult.isSuccess(lookups)) return null
  const state = menuOf(lookups.value, catalog.context)
  if (state._tag === "Gone") return null
  const item = nextStep(state.menu)
  if (item === null) {
    const blocked = blockedNextStep(state.target, state.menu, catalog.context)
    if (blocked === null) return null
    const why = needTexts(blocked.reasons, null, catalog.catalog).map(show).join(" ")
    const look = nextStepLookOf(state.target, blocked, catalog.context)
    return (
      <Button
        variant="secondary"
        size="sm"
        icon={iconOf(look)}
        className={shapeOf(look)}
        aria-label={show(look.label)}
        disabledReason={why === "" ? t("unavailable") : why}
      >
        {faceOf(look, <TextView text={look.label} />)}
      </Button>
    )
  }
  const look = nextStepLookOf(state.target, item, catalog.context)
  const name = show(item.label)
  const why = recommendationOf(state.target, item, state.menu, catalog.context)
  const hint = [
    why.stage !== null
      ? t("nextStepAt", { stage: show(why.stage) })
      : why.view !== null
        ? t("nextStepIn", { view: show(why.view) })
        : why.filter !== null
          ? t("nextStepWhen", { filter: show(why.filter) })
          : t("nextStepHint"),
    why.others.length === 0 ? "" : t("nextStepAlso", { actions: f.list(why.others.map(show)) }),
  ]
    .filter((line) => line !== "")
    .join(" ")
  const label = show(look.label)
  return (
    <Tooltip
      content={
        // A label of its own ("Rebase") or an icon alone: the tooltip names the action.
        label === name && look.display !== "icon" ? (
          hint
        ) : (
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">{name}</span>
            <span>{hint}</span>
          </span>
        )
      }
    >
      <Button
        variant="primary"
        fill={look.color}
        size="sm"
        icon={iconOf(look)}
        className={shapeOf(look)}
        aria-label={label}
        onClick={() => launch({ targets: [target], subject: item.subject })}
      >
        {faceOf(look, label)}
      </Button>
    </Tooltip>
  )
}
