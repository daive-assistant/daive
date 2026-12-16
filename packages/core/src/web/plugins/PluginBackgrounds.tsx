import { PluginBoundary, useSlots } from "@daive/sdk/web"

/**
 * What the plugins that run keep up whichever page is shown (`WebPlugin.background`), mounted once
 * by the shell. Nothing of it is seen: a failure shows in a hidden box, and in the console.
 */
export const PluginBackgrounds = () => {
  const { backgrounds } = useSlots()
  return (
    <div hidden>
      {backgrounds.map(({ plugin, value: Background }) => (
        <PluginBoundary key={plugin} plugin={plugin}>
          <Background />
        </PluginBoundary>
      ))}
    </div>
  )
}
