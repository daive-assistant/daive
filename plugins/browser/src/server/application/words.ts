/** What Claude reads when a call is turned down. English: a model reads it, never the person. */
export const WORDS = {
  noPage: "No page is open. Open one first with browser_open.",
  notWeb: "Only http and https addresses open in this browser.",
  gone: (ref: string) => `Read the page again: ${ref} is from a page that is gone.`,
  changed: "The page changed since. Nothing was done. Read the page again before acting.",
  many: (count: number) =>
    `${count} browsers are open already, in other sessions. Nothing was opened. Tell the person, who can stop one.`,
  noHand: "The person does not have the hand.",
}
