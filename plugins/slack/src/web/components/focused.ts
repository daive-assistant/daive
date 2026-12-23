/** The way to Slack of the row that has the focus. */
const focusedAnchor = () =>
  document.activeElement
    ?.closest("[data-list-key]")
    ?.querySelector<HTMLAnchorElement>("a[data-open-slack]")

/** Opens in Slack the message whose row has the focus. */
export const openFocused = () => focusedAnchor()?.click()

/** Its link. */
export const focusedLink = () => focusedAnchor()?.href
