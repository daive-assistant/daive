import { Value } from "@daive/sdk/contracts"
import { tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { LIMITS, QUOTE_MAX, SUMMARY_MAX, TEXT_MAX, TITLE_MAX } from "./thing.ts"

/** The tools of the base: what Claude reads of each. English: a model reads it. */

const Words = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500))
const Name = Schema.String.check(Schema.isMaxLength(40))
const End = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500))
const Quote = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(QUOTE_MAX))

/** A thing Claude writes. */
export const WrittenThing = Schema.Struct({
  id: Schema.optionalKey(
    End.annotate({
      description:
        "The id of a thing you wrote before, to change it: what you leave out of it stays. Left out for a new one.",
    }),
  ),
  as: Schema.optionalKey(
    Schema.String.annotate({
      description:
        "A name for this thing in this call alone, `$` then letters or digits (`$1`), so that a relation of the same call can name a new one.",
    }).check(Schema.isPattern(/^\$[A-Za-z0-9_]{1,40}$/)),
  ),
  type: Name,
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(TITLE_MAX)),
  text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(TEXT_MAX))),
  summary: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(SUMMARY_MAX))),
  fields: Schema.optionalKey(Schema.Record(Schema.String, Value)),
  quote: Quote,
  distinctFrom: Schema.optionalKey(
    Schema.Array(End).annotate({
      description: "The ids you were told are close, when this one is really another thing.",
    }),
  ),
})
export type WrittenThing = typeof WrittenThing.Type

/** What names a thing where one is asked for. */
const Named = End.annotate({
  description:
    "The id of a thing of the base, the `as` of a new one of this call (`$1`), or a reference of the person's tools (ENG-7, a URL). Never a title.",
})

/** A relation Claude writes. */
export const WrittenRelation = Schema.Struct({
  name: Name,
  from: Named,
  to: Named,
  quote: Quote,
})
export type WrittenRelation = typeof WrittenRelation.Type

/** A short summary Claude gives to a thing of a tool, by its reference. */
export const WrittenSummary = Schema.Struct({
  of: Named,
  summary: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(SUMMARY_MAX)),
})
export type WrittenSummary = typeof WrittenSummary.Type

export const TOOLS = {
  // ——— Given to every session: they read ———
  ontology: tool({
    description:
      "The types of things this project's knowledge base holds, their fields, and how they relate, with how many there are of each. Read it before knowledge_query or knowledge_write.",
    parameters: Schema.Struct({}),
  }),
  search: tool({
    description: `Search the project's knowledge base by meaning and by words, in any language: decisions, pitfalls, services, and the issues and changes they are about. ${LIMITS.search} things at most, each with who wrote it and from what. What Claude wrote is a lead to check, not a proof.`,
    parameters: Schema.Struct({
      about: Words,
      type: Schema.optionalKey(Name),
    }),
  }),
  around: tool({
    description: `Read one thing of the knowledge base whole, and what it is related to. \`thing\` is its id, or a reference of one of the person's tools (ENG-7, a URL). \`steps\` is 1 or 2. ${LIMITS.around} things at most.`,
    parameters: Schema.Struct({
      thing: End,
      steps: Schema.optionalKey(Schema.Literals([1, 2])),
    }),
  }),
  query: tool({
    description: `Ask the knowledge base in Cypher (Neo4j), to read only: a write, LOAD CSV and procedures are refused. Labels and relations are those of knowledge_ontology. Every thing has the label DaiveThing, daive_id, title, text, summary, and its fields as properties; start with MATCH (n:DaiveThing {daive_base: $base}), \`$base\` is given. ${LIMITS.rows} rows and 10 seconds at most.`,
    parameters: Schema.Struct({
      cypher: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
    }),
  }),
  remember: tool({
    description:
      "Keep a note for the knowledge base: what the person asks to remember, or something this session learned that would have saved an hour. It waits in the inbox of the agent that writes the base, which puts it in its place. Say it whole, in a few sentences, with why.",
    parameters: Schema.Struct({
      note: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4000)),
      /** References it is about: ids of the base, `ENG-7`, URLs. */
      about: Schema.optionalKey(Schema.Array(End).check(Schema.isMaxLength(20))),
    }),
  }),

  // ——— Given to the agent that names them ———
  inbox: tool({
    description:
      "What is new since the knowledge base was last fed: sessions that ended, issues and changes that were closed or merged, notes to remember. The oldest first, 30 at most, and how many more wait.",
    parameters: Schema.Struct({}),
  }),
  read_item: tool({
    description:
      "Read an item of the inbox: what was said in a session (never the output of its commands), what an issue or a change says of itself, or a note. Long ones come in parts: `part` starts at 1, and the answer says how many there are.",
    parameters: Schema.Struct({ item: End, part: Schema.optionalKey(Schema.Int) }),
  }),
  done: tool({
    description:
      "Take items out of the inbox, once what they teach is written, or when they teach nothing. What a session said after you read it stays, to be read in turn.",
    parameters: Schema.Struct({
      items: Schema.Array(End).check(Schema.isMinLength(1), Schema.isMaxLength(30)),
    }),
  }),
  in_my_tools: tool({
    description:
      "List the things of one of the person's tools (issues, changes, pages) of a type of the ontology that comes from them, whether the base has them or not. 50 at most, `after` is the id the last answer ended with.",
    parameters: Schema.Struct({
      type: Name,
      words: Schema.optionalKey(Words),
      after: Schema.optionalKey(End),
    }),
  }),
  write: tool({
    description:
      "Write in the knowledge base, all of it or nothing: things of the person's own types, relations between things, and short summaries of the things of their tools. Each thing and relation carries `quote`, the sentence it comes from. A thing too close to one the base has is refused with that one: change it by its id, or say with `distinctFrom` that they differ. What the person wrote cannot be changed: write yours and relate it with CONTRADICTS. To relate two new things in one call, give each an `as` ($1, $2) and name them by it in `from` and `to`. 20 things and 60 relations at most.",
    parameters: Schema.Struct({
      item: Schema.optionalKey(
        End.annotate({
          description:
            "The id of the item of the inbox all of this comes from (session:…, target:…, note:…), while it waits there: it says where it was learned. Left out, it is said to come from this session.",
        }),
      ),
      things: Schema.optionalKey(Schema.Array(WrittenThing).check(Schema.isMaxLength(20))),
      relations: Schema.optionalKey(Schema.Array(WrittenRelation).check(Schema.isMaxLength(60))),
      summaries: Schema.optionalKey(Schema.Array(WrittenSummary).check(Schema.isMaxLength(60))),
      remove: Schema.optionalKey(
        Schema.Array(End)
          .annotate({
            description:
              "The ids of things and relations you wrote that no longer hold. A thing goes with its relations.",
          })
          .check(Schema.isMaxLength(20)),
      ),
    }),
  }),
  suggest_type: tool({
    description:
      "Suggest to the person a type or a relation the ontology lacks, when several things have no place in it. They decide: nothing changes until they accept it.",
    parameters: Schema.Struct({
      name: Name,
      description: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(400)),
      /** For a relation: the types it goes from and to. Absent for a type. */
      from: Schema.optionalKey(Schema.Array(Name)),
      to: Schema.optionalKey(Schema.Array(Name)),
      why: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(600)),
    }),
  }),

  // ——— Given to the author of the ontology alone ———
  check_ontology: tool({
    description:
      "Check the ontology file you write: the problems Daive sees in it, by place (at), and what the base already holds that would no longer fit. None: it is ready to be saved.",
    parameters: Schema.Struct({}),
  }),
  list_kinds: tool({
    description:
      "The kinds of things the person's tools give in this project (issues, merge requests, pages), whose names go in `from`, with a few titles of each, and the folders they work in.",
    parameters: Schema.Struct({}),
  }),
}

/** The tools every session gets, and those an agent names. */
export const READING_TOOLS = ["ontology", "search", "around", "query", "remember"] as const
export const KEEPER_TOOLS = [
  "inbox",
  "read_item",
  "done",
  "in_my_tools",
  "write",
  "suggest_type",
] as const
/** What an agent needs to empty the inbox: without one of them, it could not feed the base alone. */
export const FEEDING_TOOLS = ["inbox", "read_item", "write", "done"] as const
/** Those of « Create with Claude »: they only read. */
export const AUTHOR_TOOLS = ["check_ontology", "list_kinds"] as const
