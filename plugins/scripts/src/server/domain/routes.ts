/** The plugin's id: its pages are under `/p/scripts`, its session tools `scripts_<name>`. */
export const PLUGIN_ID = "scripts"

/** The editor of the script `name` (the web's `editorRoute`): where a run and a card lead. */
export const scriptEditorRoute = (name: string): string =>
  `/p/${PLUGIN_ID}/s/${encodeURIComponent(name)}`

/** The editor of the draft `id` (the web's `draftRoute`): where its conversation and its tests lead. */
export const scriptDraftRoute = (id: string): string =>
  `/p/${PLUGIN_ID}/d/${encodeURIComponent(id)}`
