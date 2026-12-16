/** The longest workspace id (`WorkspaceId`: `^[a-z0-9][a-z0-9-]{0,39}$`). */
export const WORKSPACE_ID_AT_MOST = 40

/** The id of a workspace whose name gives nothing to keep. */
const FALLBACK_ID = "workspace"

/** `Mon API (v2)` → `mon-api-v2`: accents stripped, lower case, `[a-z0-9-]`, at most 40 characters. */
export const slugOf = (name: string): string => {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, WORKSPACE_ID_AT_MOST)
    .replace(/-+$/, "")
  return slug === "" ? FALLBACK_ID : slug
}

/**
 * A new workspace's id from its name, never one of `taken`: `api`, then `api-2`, `api-3`… An id
 * never changes after the workspace is added: free text never names things.
 */
export const workspaceIdOf = (name: string, taken: ReadonlySet<string>): string => {
  const base = slugOf(name)
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const suffix = `-${n}`
    const id = `${base.slice(0, WORKSPACE_ID_AT_MOST - suffix.length).replace(/-+$/, "")}${suffix}`
    if (!taken.has(id)) return id
  }
}
