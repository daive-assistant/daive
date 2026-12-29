import { defineStore } from "@daive/sdk/plugin"
import { LinearMessages as M } from "../messages.ts"

/**
 * What the plugin keeps of Linear, in the core's store: a copy of the issues of my teams and of
 * mine, and what they name (teams with their states, labels, projects, people). A row holds what
 * the page shows; the fields declared here are those the store reads, and those a relation or a
 * script of mine may read of it (a person's name).
 *
 * - `issue`: `{ key, team (its key), parent (its parent's id, or null), open, mine, updatedAt,
 *   issue }`, `issue` the whole issue (`Issue`), its description included.
 * - `team`, `label`, `project`, `user`: what the issues name.
 * - `view`: the issues a view of Linear holds, one row per view (`ViewRow`), by the view's id.
 * - `cursor`: one row, `CURSOR_ID`, where the copy stands (`CursorRow`): written in the same batch
 *   as the issues, never ahead of them.
 *
 * Its data source `synced`, one instance (`SYNCED_KEY`), parameters `{ teams }`: changing the teams
 * starts the copy again, telling nobody. Its data source `view`, one instance per Linear view one
 * of my views names (`linear_view:<id>`), parameters `{ id }`: opened and closed as the views' files
 * change. Its data source `opened`, one instance per issue whose page I opened and that the copy
 * does not hold, by the issue's id, parameters `{ id }`: 50 at most, closed after a day unwatched.
 */
export const LINEAR_STORE = defineStore({
  version: 1,
  kinds: {
    issue: {
      id: "string",
      fields: {
        key: "string",
        team: "string",
        parent: "string",
        open: "boolean",
        mine: "boolean",
        updatedAt: "string",
      },
      indexes: ["key", "team", "parent"],
    },
    team: { id: "string", fields: { key: "string" } },
    label: { id: "string", fields: { name: "string" } },
    project: { id: "string", fields: { name: "string" } },
    user: {
      id: "string",
      fields: { name: "string", handle: "string", isMe: "boolean" },
      labelField: "name",
    },
    view: { id: "string", fields: { issues: "string[]" } },
    cursor: { id: "string", fields: {} },
  },
  sources: {
    synced: {
      label: M.text("source.synced"),
      kinds: ["issue", "team", "label", "project", "user", "cursor"],
    },
    view: {
      label: M.text("source.view"),
      kinds: ["view"],
    },
    opened: {
      label: M.text("source.opened"),
      kinds: ["issue"],
    },
  },
})

/** The one instance of the source `synced`. */
export const SYNCED_KEY = "all"

/** The id of the cursor's one row. */
export const CURSOR_ID = "cursor"

/** The parameters of `synced`: the teams the settings name, none for those I am a member of. */
export interface SyncedParams {
  readonly teams: ReadonlyArray<string>
}

/** The parameters of `view`: the Linear view it follows. */
export interface ViewParams {
  readonly id: string
}

/** The parameters of `opened`: the issue it keeps read. */
export interface OpenedParams {
  readonly id: string
}

/** The row of a Linear view: the ids of the issues it holds, and when it was last read whole. */
export interface ViewRow {
  readonly issues: ReadonlyArray<string>
  /** When it was read whole, epoch ms: an hour later, it is again. */
  readonly fullAt: number
  /** When its read began, ISO: the copy's issues changed since are asked about at the next one. */
  readonly readAt: string
}
