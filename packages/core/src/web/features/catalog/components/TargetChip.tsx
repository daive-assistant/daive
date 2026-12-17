import type { TargetRef } from "@daive/sdk/contracts"
import { TextView } from "@daive/sdk/i18n/react"
import { Chip } from "@daive/sdk/ui"
import { useTargetKindIcon } from "@daive/sdk/web"
import { useMenuContext } from "../data/useCatalog.ts"

/**
 * `Host.TargetChip`: a target as a chip, with its kind's icon (`targetLooks`, a folder for a
 * workspace); its label, or its kind's name and its id until the catalog gives the label.
 */
export const TargetChip = ({
  target,
  label,
}: {
  readonly target: TargetRef
  readonly label?: string
}) => {
  const catalog = useMenuContext()
  const icon = useTargetKindIcon()(target.kind)
  if (label !== undefined) {
    return (
      <Chip mono icon={icon}>
        {label}
      </Chip>
    )
  }
  const kind = catalog?.catalog.targetKinds.find((one) => one.kind === target.kind)
  return (
    <Chip mono icon={icon}>
      {kind === undefined ? target.kind : <TextView text={kind.label} />} {target.id}
    </Chip>
  )
}
