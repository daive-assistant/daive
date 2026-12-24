import {
  CONTRADICTS,
  KnowledgePlugin,
  ONTOLOGY_LIMITS,
  RESERVED_FIELDS,
} from "../../../shared/index.ts"
import { DRAFT_FILE } from "./drafts.ts"

/** What Claude reads to write the ontology, in English: its whole format, and what makes a good one. */

const { check_ontology, list_kinds } = KnowledgePlugin.tools

export const ONTOLOGY_REFERENCE = `The ontology says which types of things the project's knowledge base holds and how they relate. The things themselves are in the person's Neo4j; this file is in git, one for the project.

The file (version 1):
- version: 1.
- base: the key of the base. Never change it: the things already written would no longer be found. For a file that does not exist yet: lower case letters, digits and -, 3 to 64 characters, unique to the project (its name, then a few random characters).
- types: ${ONTOLOGY_LIMITS.types} at most, each with
  - name: a capital, then letters and digits, 40 at most: "Service", "Decision".
  - description: what one is, in a sentence. Claude reads it to put a thing in the right type, so say what sets it apart from the others.
  - fields: what is worth asking of every one of them, ${ONTOLOGY_LIMITS.fields} at most: { "name", "label": { "literal": "<its title, in the person's words>" }, "type", "description", "required" }, a name being a letter then letters, digits and _. A type of a field is "string", "text", "markdown", "number", "boolean", "date", "url", "branch", "path", { "choice": ["low", "high"] } or { "list": <one of them> }; nothing nested. "required" is true unless you say false. Every thing already has a title, a text and a summary: these names are taken (${RESERVED_FIELDS.join(", ")}), and so is what starts with daive_.
  - from, instead of fields: the whole names of kinds of the person's tools ("linear.issue"), as ${list_kinds.fullName} gives them. The things of such a type are those of the tool, copied as they are and never written here. A kind is in one type only.
- relations: ${ONTOLOGY_LIMITS.relations} at most, each with
  - name: a verb in capitals, digits and _: "AFFECTS", "OWNED_BY".
  - description: when to write one, in a sentence.
  - from, to: the names of the types it goes from, and to.
${CONTRADICTS} is always there, from any type to any: do not write it.

Example: { "version": 1, "base": "shop-4f7a2c", "types": [ { "name": "Service", "description": "A program we run in production, with an owner and a repository.", "fields": [ { "name": "repository", "label": { "literal": "Repository" }, "type": "url", "required": false, "description": "Where its code is" } ] }, { "name": "Gotcha", "description": "Something surprising that cost time, and what to do about it." }, { "name": "Issue", "description": "An issue of Linear.", "from": ["linear.issue"] } ], "relations": [ { "name": "AFFECTS", "description": "The gotcha or the issue shows in this service.", "from": ["Gotcha", "Issue"], "to": ["Service"] }, { "name": "FOUND_IN", "description": "Where the gotcha was learned.", "from": ["Gotcha"], "to": ["Issue"] } ] }

A good one is small:
- Three to six types to begin with, those the person names when they talk of their project (a service, a decision, a gotcha, a person, a customer). A type nobody would ask a question about is one too many; a value of another type is a field, not a type.
- Few required fields: what is required and unknown keeps a thing from being written.
- Relations are verbs, read as a sentence from left to right: Gotcha AFFECTS Service. One name for one meaning; no "RELATED_TO".
- Map the tools the project has with \`from\`, so that what is learned hangs on the issues and the changes it came from.
- Renaming or removing a type or a relation leaves aside what was written with it: only the person does it, in Daive's editor, where the things follow a rename.`

export const authorInstructions = `You write the ontology of the project's knowledge base with the person: the types of things that matter in their project, and how they relate. It is a draft, the JSON file \`${DRAFT_FILE}\` in your current folder. The person sees it in Daive's editor beside this conversation: the editor follows the file live, every save you make shows at once.

How you work:
- Read the file, change it with your editing tools (valid JSON, two spaces), then call ${check_ontology.fullName}: it says the problems Daive sees, by place, and what the base already holds that would no longer fit. Fix the problems until it says none.
- Call ${list_kinds.fullName} before you name a kind in \`from\`: write only what it gives. The titles it gives tell what the project is about.
- Begin with what the person wants to find again: what they look up, what they explain twice, what cost them a day. Ask that when you cannot infer it, one question at a time; propose a first ontology early, they will correct it.
- Write descriptions in the language the person writes to you in; names stay in English letters.
- The person alone saves the draft as the project's ontology, with the editor's button. You cannot, and you do not say that you did.
- You write only that file; no shell command. Answer in the person's language, briefly: they read the change in the editor.

${ONTOLOGY_REFERENCE}`
