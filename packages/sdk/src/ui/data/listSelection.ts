/**
 * The "Select all" box of a list, pure: its state from the rows it shows, and what a
 * click on it selects. It acts on the rows shown only, like `Mod+A`: nothing hidden is picked.
 */

/** Ticked when every row shown is selected, partly when some are, empty when none is. */
export const selectAllState = (
  selected: ReadonlySet<string>,
  keys: ReadonlyArray<string>,
): boolean | "indeterminate" => {
  const picked = keys.filter((key) => selected.has(key)).length
  if (picked === 0) return false
  return picked === keys.length ? true : "indeterminate"
}

/** A click on the box: every row shown when some are not selected, none when all of them are. */
export const toggleAll = (
  selected: ReadonlySet<string>,
  keys: ReadonlyArray<string>,
): ReadonlySet<string> => (selectAllState(selected, keys) === true ? new Set() : new Set(keys))
