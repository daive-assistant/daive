import type { Value } from "@daive/sdk/contracts"
import { CONTRADICTS, type Ontology, THING_LABEL } from "../shared/index.ts"
import { DATABASE, type FakeNeo4j } from "./fake.ts"

/**
 * What the sandbox's base holds: what a team knows of the app that invoices its customers. The ids
 * are fixed, so that the cues, the conversations and the tests name them.
 */

const BASE = "acme-4f7a2c"
const ISSUE_KIND = "linear.issue"
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

export const ONTOLOGY: Ontology = {
  version: 1,
  base: BASE,
  types: [
    {
      name: "Service",
      description: "A part of the app that runs by itself, and that a problem can be put on.",
      fields: [
        {
          name: "owner",
          label: { literal: "Owner" },
          type: "string",
          required: false,
          description: "Who answers for it",
        },
      ],
    },
    {
      name: "Decision",
      description: "What we chose, and why: what a newcomer would otherwise ask again.",
      fields: [
        {
          name: "status",
          label: { literal: "Status" },
          type: { choice: ["proposed", "accepted", "replaced"] },
          required: true,
          description: "Where it stands",
        },
      ],
    },
    {
      name: "Pitfall",
      description: "Something surprising that cost time, and what to do about it.",
      fields: [
        {
          name: "cost",
          label: { literal: "What it cost" },
          type: "string",
          required: false,
          description: "The time or the money it took the last time",
        },
      ],
    },
    { name: "Issue", description: "An issue of Linear.", from: [ISSUE_KIND] },
  ],
  relations: [
    {
      name: "AFFECTS",
      description: "It shows in this service, or changes how it works.",
      from: ["Pitfall", "Decision", "Issue"],
      to: ["Service"],
    },
    {
      name: "FOUND_IN",
      description: "The issue it was learned from.",
      from: ["Pitfall", "Decision"],
      to: ["Issue"],
    },
    {
      name: "ANSWERS",
      description: "The decision is what we do about the pitfall.",
      from: ["Decision"],
      to: ["Pitfall"],
    },
    {
      name: "DEPENDS_ON",
      description: "The first stops working without the second.",
      from: ["Service"],
      to: ["Service"],
    },
  ],
}

type Props = Readonly<Record<string, Value>>
type Node = FakeNeo4j["graph"]["nodes"][number]
type Edge = FakeNeo4j["graph"]["edges"][number]

/** Who wrote something, when, and what it was learned from. */
interface Written {
  readonly by: "me" | "claude"
  readonly daysAgo: number
  readonly source?: string
  readonly quote?: string
  readonly outside?: true
  readonly batch?: string
}

const defined = (props: Readonly<Record<string, Value | undefined>>): Props =>
  Object.fromEntries(
    Object.entries(props).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])),
  )

const proof = (now: number, { by, daysAgo, source, quote, outside, batch }: Written): Props =>
  defined({
    daive_by: by,
    daive_at: Math.round(now - daysAgo * DAY),
    daive_batch: batch,
    daive_source: source,
    daive_quote: quote,
    daive_trust: outside === true ? "outside" : by === "me" ? "own" : "team",
  })

const keyOf = (id: string): string => `${BASE}/${id}`
/** The id of an issue of Linear's sandbox in the base. */
export const issueId = (number: number): string => `${ISSUE_KIND}:issue-eng-${number}`

/** What the agent learned the night before, all in one write. */
const NIGHT: Written = {
  by: "claude",
  daysAgo: 0.4,
  source: "Session « Cache the totals »",
  batch: "last-night",
}
/** What I wrote last, by hand. */
const MINE: Written = { by: "me", daysAgo: 1.2, batch: "by-hand" }

interface Spec extends Written {
  readonly id: string
  readonly type: string
  readonly title: string
  readonly text?: string
  readonly fields?: Props
}

const service = (id: string, title: string, text: string, owner: string): Spec => ({
  id,
  type: "Service",
  title,
  text,
  fields: { owner },
  by: "me",
  daysAgo: 40,
})

const THINGS: ReadonlyArray<Spec> = [
  service("billing", "Billing", "Makes the invoices and keeps what is paid.", "Ada"),
  service("webhooks", "Webhooks", "Receives what the bank and the shop send.", "Ada"),
  service("exports", "Exports", "Gives the accounts as files, on demand or at night.", "Ana"),
  service("imports", "Imports", "Reads the files customers send.", "Bob"),
  service("accounts", "Accounts", "Who a person is, their sessions and their rights.", "Bob"),
  {
    id: "cents",
    type: "Decision",
    title: "Money is kept in cents, as whole numbers",
    text: "A float lost a cent in one invoice out of forty. Every amount is a whole number of cents until it is shown.",
    fields: { status: "accepted" },
    by: "me",
    daysAgo: 38,
  },
  {
    id: "vat-per-line",
    type: "Decision",
    title: "VAT is rounded on each line, then added up",
    text: "The accountant checks the invoice line by line: what is printed must add up.",
    fields: { status: "accepted" },
    by: "me",
    daysAgo: 21,
  },
  {
    id: "vat-on-total",
    type: "Decision",
    title: "The tax is computed once, on the whole invoice",
    text: "Rounding each line drifts by a few cents on long invoices: the tax authority expects the rate applied to the sum.",
    fields: { status: "proposed" },
    by: "claude",
    daysAgo: 3,
    source: "Session « Round VAT per line »",
    quote: "On 200 lines we are 11 cents off what the tax office computes.",
  },
  {
    id: "idempotency",
    type: "Decision",
    title: "Every webhook carries a key, and a key is handled once",
    text: "The key is kept a week with the answer that was given; the same key gets the same answer.",
    fields: { status: "accepted" },
    by: "claude",
    daysAgo: 9,
    source: "ENG-12",
    quote: "Store the key before the work, not after.",
  },
  {
    id: "streamed-exports",
    type: "Decision",
    title: "Exports are streamed, never built in memory",
    text: "A year of accounts is 900 MB: the server died twice.",
    fields: { status: "accepted" },
    by: "me",
    daysAgo: 30,
  },
  {
    id: "cursor",
    type: "Decision",
    title: "Lists are paged by cursor, not by offset",
    text: "With an offset, a row that arrives while someone reads is seen twice or missed.",
    fields: { status: "accepted" },
    by: "claude",
    daysAgo: 6,
    source: "ENG-35",
    quote: "Offsets skip rows when an export runs while orders come in.",
  },
  {
    id: "utc",
    type: "Decision",
    title: "Hours are stored in UTC and shown in the customer's time zone",
    fields: { status: "accepted" },
    ...MINE,
  },
  {
    id: "double-invoice",
    type: "Pitfall",
    title: "Retries double the invoice",
    text: "The bank sends a webhook again when we take more than ten seconds, even when the first one went through. Without a key, we invoice twice.\n\nAnswer 200 first, then work.",
    fields: { cost: "31 customers charged twice in March" },
    by: "claude",
    daysAgo: 9,
    source: "ENG-12",
    quote: "It timed out on their side only: we had already made the invoice.",
  },
  {
    id: "excel-accents",
    type: "Pitfall",
    title: "Excel breaks the accents of a CSV",
    text: "It reads the file as Latin-1 unless it starts with a byte order mark. Write one, for Excel only.",
    fields: { cost: "A day, twice" },
    by: "claude",
    daysAgo: 12,
    source: "ENG-31",
    quote: "Ana opens it in Numbers and all is well; in Excel, é becomes Ã©.",
  },
  {
    id: "empty-file",
    type: "Pitfall",
    title: "An empty file is imported as a success",
    text: "No row is not an error for the parser: the customer is told that all went well. Count the rows before saying so.",
    by: "claude",
    daysAgo: 5,
    source: "ENG-40",
    quote: "They thought their 400 contacts were in.",
  },
  {
    id: "stale-totals",
    type: "Pitfall",
    title: "The cached totals survive a refund",
    text: "A refund changes no invoice, so nothing empties the cache: the dashboard is wrong until midnight. Empty it on `refund.created` too.",
    fields: { cost: "Half a day" },
    ...NIGHT,
    quote: "The totals were right in the database and wrong on screen.",
  },
  {
    id: "long-days",
    type: "Pitfall",
    title: "A day is not always 24 hours long",
    text: "Twice a year it has 23 or 25: the nightly export ran twice, then not at all. Add days with the calendar, never with milliseconds.",
    by: "me",
    daysAgo: 25,
  },
  {
    id: "login-loop",
    type: "Pitfall",
    title: "An expired cookie sends the login page in a loop",
    text: "Seen with Safari when the cookie has no domain.",
    by: "claude",
    daysAgo: 4,
    source: "A public thread of the browser's forum",
    quote: "Clearing the cookies fixed it for me.",
    outside: true,
  },
  // Its type is no longer in the ontology: what the first page says no longer fits.
  {
    id: "roll-back",
    type: "Runbook",
    title: "Roll back a release",
    text: "Put the last tag back, then empty the cache of the totals.",
    by: "me",
    daysAgo: 60,
  },
]

/** The issues of Linear's sandbox something here is about, as the base copies them. */
const ISSUES: ReadonlyArray<readonly [number: number, title: string]> = [
  [7, "Round VAT per line"],
  [9, "Cache the totals"],
  [12, "Retry webhooks"],
  [31, "Export as CSV"],
  [33, "Fix time zones"],
  [35, "Paginate exports"],
  [40, "Reject empty files"],
]

type Link = readonly [from: string, name: string, to: string]

const RELATIONS: ReadonlyArray<readonly [Written, ReadonlyArray<Link>]> = [
  [
    { by: "me", daysAgo: 20 },
    [
      ["billing", "DEPENDS_ON", "webhooks"],
      ["exports", "DEPENDS_ON", "billing"],
      ["cents", "AFFECTS", "billing"],
      ["vat-per-line", "AFFECTS", "billing"],
      ["vat-per-line", "FOUND_IN", issueId(7)],
      ["streamed-exports", "AFFECTS", "exports"],
      ["long-days", "AFFECTS", "exports"],
      ["long-days", "FOUND_IN", issueId(33)],
    ],
  ],
  [
    { by: "claude", daysAgo: 6, source: "Session « Paginate exports »" },
    [
      ["double-invoice", "AFFECTS", "billing"],
      ["double-invoice", "AFFECTS", "webhooks"],
      ["double-invoice", "FOUND_IN", issueId(12)],
      ["idempotency", "ANSWERS", "double-invoice"],
      ["idempotency", "AFFECTS", "webhooks"],
      ["excel-accents", "AFFECTS", "exports"],
      ["excel-accents", "FOUND_IN", issueId(31)],
      ["cursor", "AFFECTS", "exports"],
      ["cursor", "FOUND_IN", issueId(35)],
      ["empty-file", "AFFECTS", "imports"],
      ["empty-file", "FOUND_IN", issueId(40)],
      ["login-loop", "AFFECTS", "accounts"],
      ["vat-on-total", "FOUND_IN", issueId(7)],
      ["vat-on-total", CONTRADICTS, "vat-per-line"],
    ],
  ],
  [
    NIGHT,
    [
      ["stale-totals", "AFFECTS", "billing"],
      ["stale-totals", "FOUND_IN", issueId(9)],
    ],
  ],
  [MINE, [["utc", "ANSWERS", "long-days"]]],
]

/** The graph of the base `ready` gives. Its words and embeddings are left to Daive, as a hand would. */
const graphOf = (now: number): FakeNeo4j["graph"] => ({
  nodes: [
    ...THINGS.map(
      (spec): Node => ({
        labels: [THING_LABEL, spec.type],
        props: {
          ...defined({ title: spec.title, text: spec.text }),
          ...spec.fields,
          daive_key: keyOf(spec.id),
          daive_base: BASE,
          daive_id: spec.id,
          ...proof(now, spec),
        },
      }),
    ),
    ...ISSUES.map(
      ([number, title]): Node => ({
        labels: [THING_LABEL, "Issue"],
        props: {
          title,
          label: `ENG-${number}`,
          url: `https://linear.app/acme/issue/ENG-${number}`,
          tags: [],
          daive_key: keyOf(issueId(number)),
          daive_base: BASE,
          daive_id: issueId(number),
          daive_kind: ISSUE_KIND,
          daive_target: `issue-eng-${number}`,
          daive_by: "tool",
          daive_at: now - 20 * DAY,
          daive_trust: "team",
        },
      }),
    ),
  ],
  edges: RELATIONS.flatMap(([written, links]) =>
    links.map(
      ([from, name, to]): Edge => ({
        name,
        from: keyOf(from),
        to: keyOf(to),
        props: { daive_id: `${from}-${name}-${to}`, ...proof(now, written) },
      }),
    ),
  ),
})

/** A Neo4j with nothing in it: what `empty` connects to. */
export const EMPTY_WORLD: FakeNeo4j = { down: false, graph: { nodes: [], edges: [] } }
export const readyWorld = (now: number): FakeNeo4j => ({ down: false, graph: graphOf(now) })

/** The files of the writes that can still be undone, made at `url`, by their names. */
export const batchFiles = (now: number, url: string): Readonly<Record<string, unknown>> => {
  const { nodes, edges } = graphOf(now)
  const titleOf = (key: string) =>
    String(nodes.find(({ props }) => props.daive_key === key)?.props.title ?? key)
  const idOf = (key: string) => key.slice(BASE.length + 1)
  return Object.fromEntries(
    [NIGHT, MINE].map(({ batch: id = "", by, daysAgo, source = null }) => {
      const isOf = ({ props }: { readonly props: Props }) => props.daive_batch === id
      const things = nodes.filter(isOf).map(({ labels, props }) => ({
        id: String(props.daive_id),
        title: String(props.title),
        before: null,
        after: { type: labels.find((label) => label !== THING_LABEL) ?? "", props },
      }))
      const relations = edges.filter(isOf).map(({ name, from, to, props }) => ({
        id: String(props.daive_id),
        title: `${titleOf(from)} ${name} ${titleOf(to)}`,
        name,
        from: idOf(from),
        to: idOf(to),
        before: null,
        after: props,
      }))
      return [
        `batches/${id}.json`,
        {
          version: 1,
          place: `${url}/${DATABASE}/${BASE}`,
          batch: {
            id,
            at: Math.round(now - daysAgo * DAY),
            by,
            session: null,
            source,
            added: things.length + relations.length,
            changed: 0,
            removed: 0,
            titles: things.map(({ title }) => title),
            undone: false,
          },
          things,
          relations,
        },
      ]
    }),
  )
}

const TAUGHT = "check-the-signature"
/** What waits for the agent: a session that ended, and a note I left. */
export const TAUGHT_ITEM = `session:${TAUGHT}`
export const NOTE_ITEM = "note:finance"

/** The files of what waits for the agent and for me, by their names. */
export const waitingFiles = (now: number): Readonly<Record<string, unknown>> => ({
  "inbox.json": {
    version: 1,
    since: now,
    items: [
      {
        id: TAUGHT_ITEM,
        what: "session",
        title: "Check the signature of the webhooks",
        at: now - 50 * MINUTE,
        outside: false,
        of: { _tag: "Session", session: TAUGHT, workspace: null, cwd: "/code/app" },
      },
      {
        id: NOTE_ITEM,
        what: "note",
        title: "Finance closes the books on the 3rd: no change of the invoices before it.",
        at: now - 20 * MINUTE,
        outside: false,
        of: {
          _tag: "Note",
          text: "Finance closes the books on the 3rd: no change of the invoices before it.",
          about: ["billing"],
          session: "a-session-of-mine",
        },
      },
    ],
    taken: {},
    published: {},
  },
  [`said/${TAUGHT}.json`]: {
    version: 1,
    turns: [
      {
        at: now - 75 * MINUTE,
        who: "me",
        text: "The bank's webhooks are refused in production, all of them, since this morning.",
      },
      {
        at: now - 52 * MINUTE,
        who: "claude",
        text: "Found it. The signature is computed on the raw body, and since the new middleware we check it on the parsed one, written again: the keys come in another order, so nothing matches. I keep the raw body for that route. It took two hours to see, because the tests sign what they parse.",
      },
    ],
  },
  "suggestions.json": {
    version: 1,
    suggestions: [
      {
        id: "runbook",
        at: now - 0.4 * DAY,
        type: {
          name: "Runbook",
          description: "The steps to follow when something happens in production.",
        },
        relation: null,
        why: "Two sessions explained how to put a release back, and one thing of the base is a Runbook, which the ontology lacks.",
        session: null,
        trust: "own",
      },
    ],
  },
})
