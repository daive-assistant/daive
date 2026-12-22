import { SCRIPT_KIND } from "@daive/plugin-scripts/shared"
import { KindIcon } from "@daive/sdk/ui"
import { useSubjectLook } from "@daive/sdk/web"

/** The tile of a script a tool calls: the look it has everywhere else. */
export const ScriptTile = ({
  script,
  size,
}: {
  readonly script: string
  readonly size: 24 | 28
}) => {
  const look = useSubjectLook()({ kind: SCRIPT_KIND, name: script })
  return <KindIcon icon={look.icon} tint={look.tint} size={size} label={script} />
}
