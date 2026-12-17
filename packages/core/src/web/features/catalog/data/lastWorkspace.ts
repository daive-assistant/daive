/**
 * The workspace I last launched on from a dialog opened without one: the next "New session" picks
 * it first. Kept in this browser only.
 */
const KEY = "daive.launch.workspace"

export const lastWorkspace = (): string | null => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export const rememberWorkspace = (id: string): void => {
  try {
    localStorage.setItem(KEY, id)
  } catch {
    // A browser that keeps nothing: the dialog asks again next time.
  }
}
