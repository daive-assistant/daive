import { type AnyCatalog, defineMessages } from "../i18n/index.ts"

/**
 * What the SDK's own web pieces say (`PluginBoundary`, `OutputView`), namespace `core.sdk`, which no
 * plugin may take. The app registers it (`sdkWebCatalogs`).
 */
export const SdkWebMessages = defineMessages("core.sdk", {
  en: {
    pluginFailed: (p: { plugin: string }) => `The plugin ${p.plugin} failed to render.`,
    retry: "Retry",
    seePlugins: "See plugins",
    "output.none": "No output",
    "output.viewMissing": "Nothing here draws this output yet: here are its fields.",
  },
})

/** The catalogs of `@daive/sdk/web`, for the app's `CatalogRegistry` to register. */
export const sdkWebCatalogs: ReadonlyArray<AnyCatalog> = [SdkWebMessages]
