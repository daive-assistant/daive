/** The plugin's id: its pages are under `/p/schedules`, its author's sessions are owned by it. */
export const PLUGIN_ID = "schedules"

/** The page of the schedule `name`: its rule's `editor`, where its author's conversation leads. */
export const scheduleRoute = (name: string): string => `/p/${PLUGIN_ID}/s/${name}`

/** The editor of the draft `id`. */
export const draftRoute = (id: string): string => `/p/${PLUGIN_ID}/d/${id}`
