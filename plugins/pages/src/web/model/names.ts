import { nameOfLabel } from "@daive/plugin-templates/shared"

/** The name offered to a page titled `title`, free among `taken`. */
export const offeredName = (title: string, taken: ReadonlySet<string>): string => {
  const base = nameOfLabel(title) || "page"
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}
