import { type AnyCatalog, defineMessages } from "../i18n/index.ts"

/**
 * What the SDK's own web pieces say (`PluginBoundary`, `OutputView`, the filter editor), namespace `core.sdk`, which no
 * plugin may take. The app registers it (`sdkWebCatalogs`).
 */
export const SdkWebMessages = defineMessages("core.sdk", {
  en: {
    pluginFailed: (p: { plugin: string }) => `The plugin ${p.plugin} failed to render.`,
    retry: "Retry",
    seePlugins: "See plugins",
    "output.none": "No output",
    "output.viewMissing": "Nothing here draws this output yet: here are its fields.",
    "filters.advanced": "Advanced filters",
    "filters.applied": (p: { filter: string }) => `Filter:\u00a0${p.filter}`,
    "filters.none": "No filter",
    "filters.new": "New filter",
    "filters.edit": (p: { filter: string }) => `Edit the filter ${p.filter}`,
    "filters.clear": (p: { filter: string }) => `Remove the filter ${p.filter}`,
    "filters.hint": "A filter applies to the view in use without being one.",
    "filterEditor.newView": "New view",
    "filterEditor.editView": "Edit the view",
    "filterEditor.newFilter": "New filter",
    "filterEditor.editFilter": "Edit the filter",
    "filterEditor.name": "Name",
    "filterEditor.conditions": "Conditions",
    "filterEditor.text": "As text",
    "filterEditor.all": "All of these conditions",
    "filterEditor.any": "At least one of these conditions",
    "filterEditor.exclude": "Exclude what matches",
    "filterEditor.addCondition": "Condition",
    "filterEditor.addGroup": "Group",
    "filterEditor.removeCondition": "Remove the condition",
    "filterEditor.removeGroup": "Remove the group",
    "filterEditor.field": "Field",
    "filterEditor.operator": "Comparison",
    "filterEditor.value": "Value",
    "filterEditor.match": "Match",
    "filterEditor.save": "Save",
    "filterEditor.cancel": "Cancel",
    "filterEditor.deleteView": "Delete the view",
    "filterEditor.deleteFilter": "Delete the filter",
    "filterEditor.deleteViewConfirm": (p: { name: string }) =>
      `Delete the view \u201c${p.name}\u201d? This cannot be undone.`,
    "filterEditor.deleteFilterConfirm": (p: { name: string }) =>
      `Delete the filter \u201c${p.name}\u201d? This cannot be undone.`,
    "filterEditor.nameNeeded": "It needs a name.",
    "filterEditor.op.is": "is",
    "filterEditor.op.isNot": "is not",
    "filterEditor.op.contains": "contains",
    "filterEditor.op.lacks": "does not contain",
    "filterEditor.op.has": "has",
    "filterEditor.op.hasNot": "does not have",
    "filterEditor.op.equals": "equals",
    "filterEditor.op.more": "more than",
    "filterEditor.op.less": "less than",
    "filterEditor.op.yes": "yes",
    "filterEditor.op.no": "no",
  },
})

/** The catalogs of `@daive/sdk/web`, for the app's `CatalogRegistry` to register. */
export const sdkWebCatalogs: ReadonlyArray<AnyCatalog> = [SdkWebMessages]
