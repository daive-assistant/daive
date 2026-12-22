import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * The issues of a value against its field type (`checkValue`, `coerceOutput`), namespace
 * `core.value`.
 */
export const ValueMessages = defineMessages("core.value", {
  en: {
    notText: "This field expects text.",
    tooLong: (p: { max: number }, f: Formatters) =>
      `This text is longer than ${f.number(p.max)} characters.`,
    notUrl: "This is not an http(s) address.",
    notBranch: "This is not a valid git branch name.",
    notNumber: "This is not a number.",
    notInteger: "This is not a whole number.",
    notBoolean: "This field expects yes or no.",
    notDate: "This is not a date (YYYY-MM-DD).",
    notDatetime: "This is not a date with its time (YYYY-MM-DDThh:mm:ssZ).",
    notChoice: (p: { values: string }) => `This value is not one of ${p.values}.`,
    notTarget: (p: { kind: string }) => `This field expects a target of kind ${p.kind}.`,
    notAnyTarget: "This field expects a target.",
    notList: "This field expects a list.",
    tooMany: (p: { max: number }, f: Formatters) =>
      f.plural(p.max, {
        one: `This list has more than ${p.max} item.`,
        other: `This list has more than ${f.number(p.max)} items.`,
      }),
    notInList: "This item is not in the offered list.",
    notRecord: "This field expects an object of named fields.",
    fieldMissing: (p: { name: string }) => `The field ${p.name} is required.`,
    notFile: "This field expects a file.",
    fileName: "This file's name is empty, too long, or holds a folder.",
    fileMediaType: "This file's type is not a media type.",
    fileTooLarge: (p: { max: number }, f: Formatters) =>
      `This file is larger than ${f.bytes(p.max)}.`,
  },
})
