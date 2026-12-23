import { PagesPlugin } from "../../shared/plugin.ts"

const ROOT = `/p/${PagesPlugin.id}`

/** A page of mine, open. */
export const pageRoute = (name: string): string => `${ROOT}/v/${name}`

/** The editor of the draft `id`. */
export const draftRoute = (id: string): string => `${ROOT}/d/${id}`
