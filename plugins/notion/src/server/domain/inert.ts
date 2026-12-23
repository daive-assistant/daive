/**
 * Claude's text made inert before it leaves: it notifies nobody I did not name, creates no block,
 * and calls no address when it is shown. My own text never goes through here. Pure.
 */

export interface InertInput {
  readonly text: string
  /** The names of the people I asked to notify: their mentions alone stay. Never a group nor an agent. */
  readonly notify: ReadonlyArray<string>
  /** The text it replaces: a tag it already holds may stay, to the character. */
  readonly old?: string
}

/** What leaves, and what was changed in it, for the card to say. */
export interface InertText {
  readonly text: string
  /** The people it does notify, by name, once each. */
  readonly notifies: ReadonlyArray<string>
  /** Whoever was made plain text, by name, once each. */
  readonly plain: ReadonlyArray<string>
  /** How many tags were escaped. */
  readonly escaped: number
  /** How many images and media were made links. */
  readonly images: number
}

/** `text` as it may leave. A stub: it lets nothing out. */
export const inertOf = (_input: InertInput): InertText => ({
  text: "",
  notifies: [],
  plain: [],
  escaped: 0,
  images: 0,
})
