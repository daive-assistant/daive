/**
 * Saves `text` as the file `name` of the browser's downloads (an export: `.json`, `.md`, `.html`).
 * The object URL is let go a moment after the click, once the browser took it.
 */
export const downloadText = (name: string, type: string, text: string): void => {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
