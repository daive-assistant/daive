import { defineMessages } from "../../i18n/index.ts"

/**
 * What a JSON Schema says that Daive does not read (`typeOfSchema`, `specsOfSchema`), namespace
 * `core.schema`. Each one names what to write in its place when there is something.
 */
export const SchemaMessages = defineMessages("core.schema", {
  en: {
    notSchema: "This place expects a schema: an object with a type.",
    typeMissing: "This schema does not say its type.",
    typeUnknown: (p: { types: string }) => `This type is not one Daive reads: ${p.types}.`,
    typeMany:
      "A field has one type. To let it be empty, leave its name out of the required ones instead.",
    keyword: (p: { word: string }) => `Daive does not read “${p.word}”. Take it out.`,
    keywordElsewhere: (p: { word: string; type: string }) =>
      `“${p.word}” says nothing of a value of type ${p.type}. Take it out.`,
    reference: (p: { word: string }) =>
      `Daive does not follow “${p.word}”. Write the schema in its place.`,
    closed:
      "An object may always hold more fields than its schema names. Take “additionalProperties” out.",
    format: (p: { formats: string }) => `This format is not one Daive reads: ${p.formats}.`,
    choices: "The values to choose from are a list of texts, at least one, each of them once.",
    choiceFormat: "A field with values to choose from has no format.",
    items: "This list does not say what its items are.",
    properties: "The properties are an object: a schema by name.",
    propertyName: "A field needs a name.",
    required: "The required fields are a list of names.",
    requiredUnknown: (p: { name: string }) =>
      `“${p.name}” is required, but no field has this name.`,
    text: (p: { word: string }) => `“${p.word}” is a text.`,
    target: "The kind of the target is a text, such as gitlab.merge_request, or * for any.",
    named: "The schema it refers to is a text, such as schemas.finding.",
    seen: (p: { word: string }) => `Only what refers to a schema (${p.word}) says how it was.`,
    namedElsewhere: "Only an object, a list or a choice refers to a schema.",
    nestedDefault: "Only an input itself has a default value, not a field in it.",
    tooDeep: (p: { max: number }) => `The fields go deeper than ${p.max} levels.`,
    tooMany: (p: { max: number }) => `There are more than ${p.max} fields in it.`,
    root: "The whole schema is an object, with a property for each field.",
    inputName: "A name has lower case letters, digits and _, 40 at most, and starts with a letter.",
    extension: (p: { word: string }) => `“${p.word}” does not read as Daive writes it.`,
    twice: (p: { name: string }) => `“${p.name}” is written twice in the same object.`,
    notJson: (p: { line: number; column: number }) =>
      `This is not JSON: look at line ${p.line}, column ${p.column}.`,
  },
})
