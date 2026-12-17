import { type TargetRef, targetKey } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Chip } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Link2 } from "lucide-react"
import { linksAtom } from "../data/catalog.ts"
import { CatalogWebMessages } from "../messages.ts"
import { linkedChips } from "../model/menuModel.ts"

/**
 * `Host.TargetLinks`: the targets tied to this one, as chips that open them; a guessed link says
 * so in words. Nothing while they are read, or when there are none.
 */
export const TargetLinks = ({
  target,
  except = [],
  exceptKinds = [],
}: {
  readonly target: TargetRef
  readonly except?: ReadonlyArray<TargetRef>
  readonly exceptKinds?: ReadonlyArray<string>
}) => {
  const t = useT(CatalogWebMessages)
  const links = useAtomValue(linksAtom(JSON.stringify(target)))
  if (!AsyncResult.isSuccess(links)) return null
  const hidden = new Set(except.map(targetKey))
  const chips = linkedChips(links.value).filter(
    (chip) => !hidden.has(targetKey(chip.ref)) && !exceptKinds.includes(chip.ref.kind),
  )
  if (chips.length === 0) return null
  return (
    <ul aria-label={t("links")} className="flex flex-wrap items-center gap-1.5">
      {chips.map((chip) => (
        <li key={targetKey(chip.ref)}>
          <Chip icon={Link2} mono {...(chip.href === null ? {} : { href: hrefOf(chip.href) })}>
            {chip.guessed ? `${chip.label} · ${t("certainty.guessed")}` : chip.label}
          </Chip>
        </li>
      ))}
    </ul>
  )
}
