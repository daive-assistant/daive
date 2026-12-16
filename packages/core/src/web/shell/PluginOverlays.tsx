import { PluginBoundary, useSlots } from "@daive/sdk/web"

/** What the plugins keep mounted over every page (`overlays`), each in its own boundary. */
export const PluginOverlays = () => {
  const { overlays } = useSlots()
  return (
    <>
      {overlays.map(({ plugin, value: Overlay }, index) => (
        <PluginBoundary key={`${plugin}:${String(index)}`} plugin={plugin}>
          <Overlay />
        </PluginBoundary>
      ))}
    </>
  )
}
