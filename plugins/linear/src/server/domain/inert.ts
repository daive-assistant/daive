/**
 * What Daive sends to Linear in Claude's name, made inert: a model wrote it, led by what anyone
 * wrote on the issue, so nothing in it may act with my rights. Pure. What I write myself leaves as
 * I wrote it.
 *
 * What every Markdown reads (mentions, links to them, HTML, alerts, drawn tables) is the SDK's
 * (`@daive/sdk/server`, `inert.ts`). What is Linear's own is here: the address of someone's profile
 * (`https://linear.app/acme/profiles/ana`), which Linear makes a mention of, put in code.
 */
import {
  type InertRules,
  type InertUpdate,
  inertOf as inertTextOf,
  inertUpdateOf,
} from "@daive/sdk/server"

/** An address of someone's profile on Linear, which Linear renders as a mention of them. */
export const LINEAR_PROFILE = /https?:\/\/(?:www\.)?linear\.app\/[^/\s]+\/profiles\/[^\s)>\]"'`]+/i

/** What Linear reads in a line beyond Markdown: its profiles' addresses. */
export const LINEAR_INERT: InertRules = { profiles: LINEAR_PROFILE }

/**
 * `text` as Daive posts it to Linear for Claude: nothing names someone, a team or everyone
 * (`@ana`, `@all`), and no address of someone's profile is left a link. Escaped or in code, each
 * shows as it is.
 */
export const inertOf = (text: string): string => inertTextOf(text, LINEAR_INERT)

/**
 * A description Claude writes over the one Linear has: a line already there leaves as it was when
 * it is sure to wake nothing up, any other is made inert (`inertUpdateOf`).
 */
export const inertDescriptionOf = (current: string, wanted: string): InertUpdate =>
  inertUpdateOf(current, wanted, LINEAR_INERT)
