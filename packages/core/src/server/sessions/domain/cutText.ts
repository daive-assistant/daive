/** `text` trimmed, `most` characters at most: a longer one ends with an ellipsis. Pure. */
export const cutText = (text: string, most: number): string => {
  const whole = text.trim()
  if (whole.length <= most) return whole
  let end = most - 1
  // Never half a character outside the basic plane.
  const last = whole.charCodeAt(end - 1)
  if (last >= 0xd800 && last <= 0xdbff) end--
  return `${whole.slice(0, end).trimEnd()}…`
}
