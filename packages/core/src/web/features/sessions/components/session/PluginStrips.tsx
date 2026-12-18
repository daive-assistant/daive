import type { Session } from "@daive/sdk/contracts"
import { PluginBoundary, useSlots } from "@daive/sdk/web"

/**
 * The plugins' strips above the line « Now » (`WebPlugin.sessionStrips`), those whose `when`
 * accepts the session, in the order of the plugins, each in its own boundary.
 */
export const PluginStrips = ({ session }: { readonly session: Session }) => {
  const { sessionStrips } = useSlots()
  const shown = sessionStrips.filter(({ value }) => value.when?.(session) ?? true)
  if (shown.length === 0) return null
  return (
    <>
      {shown.map(({ plugin, value }) => (
        <PluginBoundary key={value.id} plugin={plugin}>
          <value.component session={session} />
        </PluginBoundary>
      ))}
    </>
  )
}
