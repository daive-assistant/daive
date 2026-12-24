import { defineMessages } from "../../i18n/index.ts"

/** What Daive says of the schemas I write, namespace `core.schemas`. */
export const SchemasMessages = defineMessages("core.schemas", {
  en: {
    "issue.nameEmpty": "A name is needed: it names the file.",
    "issue.nameInvalid":
      "Lower case letters, digits and _, 40 at most, starting with a letter (finding).",
    "issue.nameTaken": (p: { name: string }) => `Another schema is named ${p.name}.`,
    "issue.nameFile": (p: { file: string; name: string }) =>
      `The file is named ${p.file}, but the schema in it says ${p.name}.`,
    "issue.labelEmpty": "A title is needed: the editors of inputs and outputs show it.",
    "issue.shape":
      "A schema is an object, a list or a choice: the other types have no need of one.",
    "issue.noField": "An object needs at least one field.",
    "issue.itself": "This schema holds itself: take it out.",
    "issue.copy": "This whole schema only refers to another one: detach it, or use the other one.",
    "issue.file": "A schema holds no file: only an input asks for one.",
    "issue.key": (p: { field: string }) =>
      `${p.field} cannot be the key: it takes a field of this schema that is always filled, a line of text or a whole number.`,
    "issue.labelField": (p: { field: string }) =>
      `${p.field} cannot be the label: it takes a field of this schema that reads on one line.`,
    "issue.unreadable": (p: { reason: string }) => `This file does not read: ${p.reason}`,
    "refused.invalid": "This schema has problems: fix them, then save.",
    "refused.unknown": (p: { name: string }) => `There is no schema named ${p.name}.`,
    "refused.changed": "The file changed since I read it: I take its version or keep mine.",
    "refused.unreadable": (p: { name: string }) =>
      `The file of ${p.name} does not read, so Daive does not write over it: fix it by hand.`,
    "refused.write": (p: { reason: string }) => `Daive could not write the schema: ${p.reason}`,
    "refused.authorBusy":
      "Claude is writing this schema: wait for its turn to end before renaming.",
  },
})
