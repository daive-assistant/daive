import { defineMessages } from "../../i18n/index.ts"

/** What Daive says of the variables of the project, namespace `core.variables`. */
export const VariablesMessages = defineMessages("core.variables", {
  en: {
    "issue.nameEmpty": "A name is needed: a script imports the variable by it.",
    "issue.nameInvalid":
      "Letters, digits and _, 40 at most, starting with a lower case letter (backendDevs).",
    "issue.nameReserved": (p: { name: string }) =>
      `${p.name} is a word of JavaScript: a script could not import it.`,
    "issue.nameTaken": (p: { name: string }) =>
      `Another variable is named ${p.name}: upper and lower case make no difference.`,
    "issue.nameFile": (p: { file: string; name: string }) =>
      `The file is named ${p.file}, but the variable in it says ${p.name}.`,
    "issue.file": "A variable holds no file.",
    "issue.target": "A variable holds no target: only an input asks for one.",
    "issue.noField": "An object needs at least one field.",
    "issue.valueEmpty": "A value is needed.",
    "issue.valueTooLarge": (p: { max: number }) =>
      `The value is too large: ${p.max} characters of JSON at most.`,
    "issue.unreadable": (p: { reason: string }) => `This file does not read: ${p.reason}`,
    "issue.unknown": (p: { name: string }) =>
      `No variable named ${p.name} can be used: see Settings › Variables.`,
    "refused.invalid": "This variable has problems: fix them, then save.",
    "refused.unknown": (p: { name: string }) => `There is no variable named ${p.name}.`,
    "refused.changed": "The file changed since I read it: I look at it again first.",
    "refused.unreadable": (p: { name: string }) =>
      `The file of ${p.name} does not read, so Daive does not write over it: fix it by hand.`,
    "refused.write": (p: { reason: string }) => `Daive could not write the variable: ${p.reason}`,
  },
})
