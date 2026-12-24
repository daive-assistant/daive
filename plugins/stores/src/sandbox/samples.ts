import type { SchemaDocument } from "@daive/sdk/contracts"
import type { Item, Values } from "../shared/items.ts"
import type { StoreDocument } from "../shared/store.ts"

/** Three schemas and the stores made of them, as I would have written them: people, companies, books. */

export const SCHEMAS: ReadonlyArray<SchemaDocument> = [
  {
    version: 1,
    name: "company",
    label: "Company",
    description: "A company I work with.",
    keyField: "name",
    schema: {
      record: {
        name: "string",
        sector: { choice: ["software", "health", "retail", "energy"] },
        website: "url",
        people: "integer",
        notes: "markdown",
      },
      required: ["name", "sector"],
      about: { people: { label: "Employees" } },
    },
  },
  {
    version: 1,
    name: "contact",
    label: "Contact",
    description: "Someone I work with.",
    schema: {
      record: {
        name: "string",
        email: "string",
        status: { choice: ["lead", "active", "waiting", "gone"] },
        company: { target: "stores.companies" },
        tags: { list: "string" },
        last_talk: "date",
        newsletter: "boolean",
        notes: "markdown",
      },
      required: ["name", "status"],
      about: {
        email: { description: "The one they answer." },
        newsletter: { label: "Gets the newsletter" },
        notes: { description: "What to remember before the next call." },
      },
    },
  },
  {
    version: 1,
    name: "book",
    label: "Book",
    description: "A book to read, or read.",
    schema: {
      record: {
        title: "string",
        author: "string",
        state: { choice: ["to read", "reading", "read"] },
        rating: "integer",
        topics: { list: "string" },
        recommended_by: { list: { target: "schemas.contact" } },
        summary: "text",
      },
      required: ["title", "state"],
      about: {
        rating: { description: "Out of 5." },
        summary: { label: "What I kept of it" },
      },
    },
  },
]

/** Contacts is arranged by hand; the two others follow their schema. */
export const STORES: Readonly<Record<string, StoreDocument>> = {
  companies: {
    version: 1,
    title: "Companies",
    description: "Those I work with, and what I know of them.",
    singular: "Company",
    icon: "building-2",
    color: "blue",
    schema: "schemas.company",
    indexes: ["sector", "people"],
  },
  contacts: {
    version: 1,
    title: "Contacts",
    description: "Who I work with, and when we last talked.",
    singular: "Contact",
    icon: "users",
    color: "violet",
    schema: "schemas.contact",
    titleField: "name",
    indexes: ["status", "company", "tags", "last_talk"],
    list: {
      layout: "table",
      columns: ["status", "company", "company.sector", "tags", "last_talk"],
      sort: { field: "last_talk", descending: true },
    },
    form: [
      {
        title: "Who",
        fields: [
          { field: "name", width: "half" },
          { field: "email", width: "half" },
          { field: "company", width: "half" },
          { field: "status", width: "half" },
        ],
      },
      {
        title: "Follow-up",
        description: "What helps me pick up where we left off.",
        fields: [
          { field: "last_talk", width: "half" },
          { field: "newsletter", width: "half" },
          { field: "tags" },
          { field: "notes" },
        ],
      },
    ],
    page: [
      { title: "Notes", fields: [{ field: "notes" }] },
      {
        title: "About",
        aside: true,
        fields: [
          { field: "status" },
          { field: "company" },
          { field: "company.website" },
          { field: "email" },
          { field: "last_talk" },
          { field: "tags" },
          { field: "newsletter" },
        ],
      },
    ],
  },
  reading_list: {
    version: 1,
    title: "Reading list",
    description: "Books to read, and what I kept of those I read.",
    singular: "Book",
    icon: "book-open",
    color: "orange",
    schema: "schemas.book",
    indexes: ["state", "topics", "rating"],
    list: {
      layout: "cards",
      columns: ["author", "state", "rating", "recommended_by", "recommended_by.company"],
    },
  },
}

const DAY = 24 * 60 * 60 * 1000

const company = (id: string, label: string) => ({ kind: "stores.companies", id, label })
const LUMEN = company("lumen", "Lumen Health")
const ORBIT = company("orbit", "Orbit Software")
const HARVEST = company("harvest", "Harvest Market")
const TIDE = company("tide", "Tide Energy")

/** Someone of Contacts, as a relation to their schema keeps them. */
const person = (id: string, label: string) => ({ kind: "schemas.contact", id, label })

const COMPANIES: Readonly<Record<string, Values>> = {
  lumen: {
    name: LUMEN.label,
    sector: "health",
    website: "https://lumen.example",
    people: 420,
    notes:
      "Runs the booking of **three hospitals**.\n\n- Contract renewed each March\n- Their security team reads every release note",
  },
  orbit: {
    name: ORBIT.label,
    sector: "software",
    website: "https://orbit.example",
    people: 85,
  },
  harvest: { name: HARVEST.label, sector: "retail", people: 1_900 },
  tide: { name: TIDE.label, sector: "energy", website: "https://tide.example", people: 260 },
}

/** Each with how many days ago we last talked, `null` for never. */
const CONTACTS: ReadonlyArray<readonly [string, number | null, Values]> = [
  [
    "ada",
    2,
    {
      name: "Ada Moreau",
      email: "ada@lumen.example",
      status: "active",
      company: LUMEN,
      tags: ["security", "decides"],
      newsletter: true,
      notes:
        "Leads the platform team.\n\n## Before the next call\n\n- [ ] Send the summary of the audit\n- [x] Confirm the date of the migration\n\n> Prefers a short written note over a meeting.",
    },
  ],
  [
    "bruno",
    5,
    {
      name: "Bruno Keller",
      email: "bruno@orbit.example",
      status: "active",
      company: ORBIT,
      tags: ["api"],
      newsletter: false,
      notes: "Asked for webhooks on every change.",
    },
  ],
  [
    "chiara",
    9,
    {
      name: "Chiara Lund",
      email: "chiara@harvest.example",
      status: "waiting",
      company: HARVEST,
      tags: ["decides"],
      newsletter: true,
    },
  ],
  [
    "dev",
    16,
    {
      name: "Dev Anand",
      email: "dev@tide.example",
      status: "active",
      company: TIDE,
      tags: ["api", "security"],
    },
  ],
  [
    "elin",
    31,
    { name: "Elin Berg", email: "elin@orbit.example", status: "waiting", company: ORBIT },
  ],
  ["farid", 48, { name: "Farid Haddad", status: "gone", company: HARVEST, tags: ["retail"] }],
  [
    "grace",
    null,
    { name: "Grace Oduya", email: "grace@tide.example", status: "lead", company: TIDE },
  ],
  ["hugo", null, { name: "Hugo Perrin", email: "hugo@studio.example", status: "lead" }],
]

const BOOKS: ReadonlyArray<Values> = [
  {
    title: "A Philosophy of Software Design",
    author: "John Ousterhout",
    state: "read",
    rating: 5,
    topics: ["design"],
    recommended_by: [person("ada", "Ada Moreau")],
    summary: "Deep modules: a small interface over a lot of work.",
  },
  {
    title: "Designing Data-Intensive Applications",
    author: "Martin Kleppmann",
    state: "reading",
    topics: ["data", "design"],
    recommended_by: [person("bruno", "Bruno Keller"), person("dev", "Dev Anand")],
  },
  {
    title: "The Mythical Man-Month",
    author: "Fred Brooks",
    state: "read",
    rating: 4,
    topics: ["teams"],
  },
  {
    title: "Team Topologies",
    author: "Matthew Skelton, Manuel Pais",
    state: "to read",
    topics: ["teams"],
  },
  {
    title: "Crafting Interpreters",
    author: "Robert Nystrom",
    state: "to read",
    topics: ["languages"],
  },
]

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10)

/** What the stores hold, made up around `now`. */
export const itemsAt = (now: number): Readonly<Record<string, ReadonlyArray<Item>>> => {
  const item = (id: string, daysAgo: number, values: Values): Item => ({
    id,
    createdAt: now - (daysAgo + 60) * DAY,
    updatedAt: now - daysAgo * DAY,
    values,
  })
  return {
    companies: Object.entries(COMPANIES).map(([id, values], at) => item(id, at * 3 + 1, values)),
    contacts: CONTACTS.map(([id, days, values], at) =>
      item(
        id,
        days ?? at,
        days === null ? values : { ...values, last_talk: dayOf(now - days * DAY) },
      ),
    ),
    reading_list: BOOKS.map((values, at) => item(`book${at + 1}`, at * 4 + 1, values)),
  }
}
