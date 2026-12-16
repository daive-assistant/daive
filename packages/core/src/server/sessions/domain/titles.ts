/** The last segment of a folder's path: `/home/me/api/` → `api`. Pure. */
const folderNameOf = (cwd: string): string => {
  const trimmed = cwd.replace(/\/+$/, "")
  return trimmed.slice(trimmed.lastIndexOf("/") + 1) || cwd
}

/**
 * The title of a resumed session: a reference, never Claude Code's summary, which may be the first
 * prompt (things are named by reference). The name the person gave it in Claude Code
 * when there is one; otherwise its folder and the start of its id. Pure.
 */
export const resumedTitleOf = (name: string | null, cwd: string, id: string): string =>
  name !== null && name.trim() !== "" ? name.trim() : `${folderNameOf(cwd)} · ${id.slice(0, 8)}`
