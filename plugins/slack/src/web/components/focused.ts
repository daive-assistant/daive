const focusedRow = () => document.activeElement?.closest("[data-list-key]")

/** The way to Slack of the row that has the focus. */
const focusedAnchor = () => focusedRow()?.querySelector<HTMLAnchorElement>("a[data-open-slack]")

/** Opens in Slack the message whose row has the focus. */
export const openFocused = () => focusedAnchor()?.click()

/** Its link. */
export const focusedLink = () => focusedAnchor()?.href

/** My reply to the message whose row has the focus, where I may write one. */
export const replyToFocused = () =>
  focusedRow()?.querySelector<HTMLButtonElement>("button[data-reply-to]")?.click()
