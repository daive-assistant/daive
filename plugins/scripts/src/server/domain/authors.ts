import type { SessionSummary } from "@daive/sdk/contracts"
import { PLUGIN_ID } from "./routes.ts"

/** The kind of the Author's sessions, in their origin: those about a draft follow it. */
export const AUTHOR_KIND = "author"

/** Whether `session` is one of the Author's conversations on my saved script `name`. */
export const isAuthorOf = (session: SessionSummary, name: string): boolean =>
  session.origin?.plugin === PLUGIN_ID &&
  session.origin.kind === AUTHOR_KIND &&
  session.origin.label === name
