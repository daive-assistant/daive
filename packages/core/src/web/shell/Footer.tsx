import { PluginBoundary, useSlots } from "@daive/sdk/web"

/**
 * The bar under the page, aligned right: the plugins' controls (`WebPlugin.footer`), each in its
 * own boundary, and the corner left to the mode's mark. Nothing shows while there is none.
 */
export const Footer = () => {
  const { footer } = useSlots()
  return (
    <div className="flex shrink-0 items-center justify-end gap-1 pt-2 pr-9 empty:hidden">
      {footer.map(({ plugin, value: Control }, index) => (
        <PluginBoundary key={`${plugin}:${String(index)}`} plugin={plugin}>
          <Control />
        </PluginBoundary>
      ))}
    </div>
  )
}
