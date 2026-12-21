/** A folder the palette offers to open in VS Code: a workspace of this Daive. */
export interface Folder {
  readonly name: string
  readonly path: string
}

/** The fewest letters typed before the palette offers folders. */
export const FOLDERS_FROM = 2

/**
 * The folders whose name holds `query` (its case aside), those that start with it first, then
 * by name; none under two letters. Pure.
 */
export const foldersOf = (folders: ReadonlyArray<Folder>, query: string): ReadonlyArray<Folder> => {
  const typed = query.trim().toLowerCase()
  if (typed.length < FOLDERS_FROM) return []
  return folders
    .filter((folder) => folder.name.toLowerCase().includes(typed))
    .toSorted((a, b) => {
      const startA = a.name.toLowerCase().startsWith(typed) ? 0 : 1
      const startB = b.name.toLowerCase().startsWith(typed) ? 0 : 1
      return startA - startB || a.name.localeCompare(b.name)
    })
}
