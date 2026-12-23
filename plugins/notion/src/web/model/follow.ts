import {
  hintOfWorkspace,
  type Workspace,
  type WorkspaceHint,
  workspaceOfHint,
} from "@daive/sdk/contracts"
import {
  addressOf,
  compactId,
  type DatabaseInfo,
  type Follow,
  type FollowInput,
  type FollowState,
  type Looked,
  type PropertyInfo,
  type Use,
} from "../../shared/index.ts"

/** The form of what I follow, pure: what an address names becomes its first values. */

/** The types of the properties each use takes. */
const USE_TYPES: Readonly<Record<Use, ReadonlyArray<string>>> = {
  status: ["status"],
  person: ["people"],
  due: ["date"],
  key: ["unique_id"],
}

/** The properties that can be the `use` of a database. */
export const choicesOf = (
  properties: ReadonlyArray<PropertyInfo>,
  use: Use,
): ReadonlyArray<PropertyInfo> => properties.filter((one) => USE_TYPES[use].includes(one.type))

/** What else a list can show: neither the title nor what a use shows already. */
export const extrasOf = (
  properties: ReadonlyArray<PropertyInfo>,
  used: ReadonlyArray<string | null>,
): ReadonlyArray<PropertyInfo> =>
  properties.filter((one) => one.type !== "title" && !used.includes(one.id))

/**
 * The properties of the database `what` names, from what was just looked at, else from what Daive
 * holds; `null` while none was read: then nothing of it is gone.
 */
export const propertiesOf = (
  what: Follow["what"],
  looked: Looked | null,
  held: DatabaseInfo | null,
): ReadonlyArray<PropertyInfo> | null => {
  if (what._tag === "Page") return []
  if (looked?._tag === "Database" && looked.source.id === what.source) {
    return looked.source.properties
  }
  return held?.id === what.source ? held.properties : null
}

/** Whether both name the same page, or the same source of a database. */
export const namesSame = (a: Follow["what"], b: Follow["what"]): boolean =>
  a._tag === "Page"
    ? b._tag === "Page" && a.page === b.page
    : b._tag === "Database" && a.source === b.source

/** How many options of a status are in each group; `null` when it says no group. */
export const groupCountsOf = (
  property: PropertyInfo | undefined,
): { readonly todo: number; readonly doing: number; readonly done: number } | null => {
  const groups = (property?.options ?? []).map((one) => one.group)
  if (groups.every((group) => group === null)) return null
  const count = (group: "todo" | "doing" | "done") => groups.filter((one) => one === group).length
  return { todo: count("todo"), doing: count("doing"), done: count("done") }
}

/** What I follow, as the form changes it. */
export const inputOf = (follow: Follow): FollowInput => ({
  id: follow.id,
  name: follow.name,
  what: follow.what,
  workspace: follow.workspace,
  outside: follow.outside,
})

/** The name of what was found: its view's, else its title. */
export const nameOf = (looked: Looked): string => {
  if (looked._tag === "Page") return looked.title
  return looked.views.find((one) => one.id === looked.view)?.name ?? looked.title
}

/**
 * The form once an address was read. What I had chosen stays for the same source (another view of
 * it): its properties, my name when I wrote one, my notes. Another source starts from the guess.
 */
export const withLooked = (
  looked: Looked,
  now: FollowInput | null,
  named: boolean,
): FollowInput => {
  const base = {
    id: now?.id ?? null,
    name: named && now !== null ? now.name : nameOf(looked),
    workspace: now?.workspace ?? null,
    outside: now?.outside ?? false,
  }
  if (looked._tag === "Page") return { ...base, what: { _tag: "Page", page: looked.page } }
  const before = now?.what._tag === "Database" ? now.what : null
  const same = before?.source === looked.source.id
  return {
    ...base,
    what: {
      _tag: "Database",
      source: looked.source.id,
      view: looked.view,
      use: same && before !== null ? before.use : looked.use,
      show: same && before !== null ? before.show : looked.show,
      notes: before?.notes ?? false,
    },
  }
}

/** The form with `property` as its `use`: it is not shown twice. */
export const withUse = (form: FollowInput, use: Use, property: string | null): FollowInput =>
  form.what._tag === "Page"
    ? form
    : {
        ...form,
        what: {
          ...form.what,
          use: { ...form.what.use, [use]: property },
          show: form.what.show.filter((id) => id !== property),
        },
      }

/**
 * The address to look at again for something I follow; `null` before its database was read once.
 */
export const addressOfFollow = ({ follow, database }: FollowState): string | null => {
  if (follow.what._tag === "Page") return addressOf(follow.what.page)
  if (database === null) return null
  const address = database.database === null ? database.url : addressOf(database.database)
  return follow.what.view === null ? address : withView(address, follow.what.view)
}

const withView = (address: string, view: string): string =>
  `${address.split("?")[0]}?v=${compactId(view)}`

/** The value of « I pick it at each start », and of a folder this machine does not have. */
export const PICK = "pick"
export const MISSING = "missing"

/** The choice of the folder that shows `hint`. */
export const folderOf = (
  hint: WorkspaceHint | null,
  workspaces: ReadonlyArray<Workspace>,
): string => (hint === null ? PICK : (workspaceOfHint(hint, workspaces)?.id ?? MISSING))

/** What choosing `folder` keeps: the hint every machine reads as its own. */
export const hintOf = (
  folder: string,
  workspaces: ReadonlyArray<Workspace>,
  now: WorkspaceHint | null,
): WorkspaceHint | null => {
  if (folder === PICK) return null
  const workspace = workspaces.find((one) => one.id === folder)
  return workspace === undefined ? now : hintOfWorkspace(workspace)
}
