import { useT } from "@daive/sdk/i18n/react"
import { Button, Menu } from "@daive/sdk/ui"
import { useAtom } from "@effect/atom-react"
import { ChevronDown } from "lucide-react"
import { densityAtom } from "../../data/work.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { DENSITIES, type Density, type DensityPlace } from "../../model/densityModel.ts"

const LABELS = {
  summary: "densitySummary",
  normal: "densityNormal",
  everything: "densityEverything",
} as const satisfies Record<Density, string>

const HINTS = {
  summary: "densitySummaryHint",
  normal: "densityNormalHint",
  everything: "densityEverythingHint",
} as const satisfies Record<Density, string>

/**
 * « Normal ▾ »: how much the conversation draws on `place` (the page, or a tile and a panel), my
 * choice kept for every session; `v` goes to the next one. A fold I make by hand always wins.
 */
export const DensitySwitch = ({ place }: { readonly place: DensityPlace }) => {
  const t = useT(SessionsWebMessages)
  const [density, setDensity] = useAtom(densityAtom(place))
  const word = t(LABELS[density])
  return (
    <Menu
      align="end"
      aria-label={t("density")}
      trigger={
        <Button
          variant="ghost"
          size="sm"
          iconEnd={ChevronDown}
          shortcut="V"
          title={t("densityTitle", { density: word })}
          data-testid="session-density"
        >
          {word}
        </Button>
      }
      items={DENSITIES.map((one) => ({
        key: one,
        label: t(LABELS[one]),
        description: t(HINTS[one]),
        checked: one === density,
        onSelect: () => setDensity(one),
      }))}
    />
  )
}
