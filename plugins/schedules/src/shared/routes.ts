/** The plugin's id: its pages are under `/p/schedules`; its rules, its author's sessions are its own. */
export const PLUGIN_ID = "schedules"

/** The page of the schedule `name`: its rule's `editor`, where its author's conversation leads. */
export const scheduleRoute = (name: string): string => `/p/${PLUGIN_ID}/s/${name}`

/** The editor of the draft `id`. */
export const draftRoute = (id: string): string => `/p/${PLUGIN_ID}/d/${id}`

/** The list of the schedules; with `view`, their next seven days. */
export const listRoute = (view?: "week"): string =>
  `/p/${PLUGIN_ID}${view === undefined ? "" : `?view=${view}`}`

/** The page of the schedule `name`, its pause's choices open. */
export const pauseRoute = (name: string): string => `${scheduleRoute(name)}?pause=1`

/** The editor of the schedule `name`. */
export const editRoute = (name: string): string => `${scheduleRoute(name)}/edit`

/** What a new schedule starts from. */
export interface NewFrom {
  /** A sentence the form is filled with: what a proposal of Claude's says, an example. */
  readonly say?: string
  /** The name of a schedule to copy. */
  readonly from?: string
  /** Claude opened beside the form. */
  readonly claude?: boolean
}

/** The editor of a new schedule. */
export const newRoute = (start: NewFrom = {}): string => {
  const query = new URLSearchParams()
  if (start.say !== undefined && start.say !== "") query.set("say", start.say)
  if (start.from !== undefined) query.set("from", start.from)
  if (start.claude === true) query.set("claude", "1")
  const search = query.toString()
  return `/p/${PLUGIN_ID}/new${search === "" ? "" : `?${search}`}`
}

/**
 * Where an address of the page as it was leads now (one page, a schedule open by `?name=`): links
 * kept in conversations, notices and rules still open what they named. `null`: not one of them.
 */
export const movedRoute = (params: URLSearchParams): string | null => {
  const name = params.get("name")
  if (name !== null && name !== "") {
    if (params.get("edit") === "1") return editRoute(name)
    return params.get("pause") === "1" ? pauseRoute(name) : scheduleRoute(name)
  }
  if (params.get("edit") === "1" || params.get("write") === "1") {
    return newRoute({ say: params.get("say") ?? "" })
  }
  return null
}
