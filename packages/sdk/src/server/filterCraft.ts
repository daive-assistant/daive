import { Effect, Schema } from "effect"
import {
  type ConditionType,
  type FilterGrammar,
  literal,
  type NamedFilter,
  Refused,
} from "../contracts/index.ts"
import type { KeptCraft } from "./Crafts.ts"
import type { NamedFilters } from "./NamedFilters.ts"

/** How a condition of each type is written, for the model that writes one. */
const WRITTEN: Readonly<Record<ConditionType, string>> = {
  path: "a path, or a folder above it",
  person: "a username, @me for the person",
  label: "one label, quoted when it has a space",
  choice: "one of the values listed",
  flag: "yes or no: the name alone, without a value",
  contains: "a part of the text, quoted when it has a space",
  glob: "a name, * for any characters",
  number: "a number, with : or > or <",
}

const NamedDocument = Schema.Struct({ name: Schema.String, filter: Schema.String })

const referenceOf = (grammar: FilterGrammar, what: string) => `The document of ${what}:
{ "name": "<a short title, in the person's language>", "filter": "<conditions>" }

A condition is <field>:<value> (a field alone for a flag). Conditions side by side all hold (AND); OR, NOT (or - before a condition) and parentheses combine them: (label:urgent OR label:bug) -draft. An empty filter keeps everything.

The fields:
${grammar.fields
  .map(
    ({ name, type, choices }) =>
      `- ${name}: ${WRITTEN[type]}${choices === undefined ? "" : ` (${choices.join(", ")})`}`,
  )
  .join("\n")}`

/**
 * The views or the filters I make on what a plugin lists (`makeNamedFilters`), given to Dave: each
 * is a name and conditions, saved as the editor of the list saves it.
 */
export const filterCraft = <A extends NamedFilter>(
  filters: NamedFilters<A>,
  given: Pick<KeptCraft, "name" | "description"> & {
    readonly grammar: FilterGrammar
    /** Where one shows. */
    readonly route: (id: string) => string
  },
): KeptCraft => ({
  name: given.name,
  description: given.description,
  reference: Effect.succeed(referenceOf(given.grammar, `one ${given.name}`)),
  list: Effect.sync(() => [
    ...filters.current().map(({ made }) => ({
      name: made.id,
      label: made.name,
      description: made.filter,
      problems: [],
      route: given.route(made.id),
    })),
    ...filters.currentUnreadable().map((one) => ({
      name: one.id,
      label: one.id,
      problems: [{ file: one.file, code: "unreadable" }],
      route: given.route(one.id),
    })),
  ]),
  save: (id, document) =>
    Effect.gen(function* () {
      const { name, filter } = yield* Schema.decodeUnknownEffect(NamedDocument)(document).pipe(
        Effect.mapError((error) => new Refused({ message: literal(error.message) })),
      )
      return (yield* filters.save({ id, name, filter })).id
    }),
  remove: filters.remove,
})
