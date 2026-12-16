/** Whether an entry of the Settings menu, named `label`, answers the filter: every word in it. */
export const matchesMenuFilter = (filter: string, label: string): boolean => {
  const name = label.toLocaleLowerCase()
  return filter
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "")
    .every((word) => name.includes(word))
}
