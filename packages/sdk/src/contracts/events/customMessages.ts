import { defineMessages } from "../../i18n/index.ts"

/** What Daive says of the events I write and of recording one, namespace `core.customEvents`. */
export const CustomEventsMessages = defineMessages("core.customEvents", {
  en: {
    "issue.nameEmpty": "A name is needed: it names the file and the event.",
    "issue.nameInvalid":
      "Lower case letters, digits and _, 40 at most, starting with a letter (build_finished).",
    "issue.nameTaken": (p: { name: string }) => `Another event is named ${p.name}.`,
    "issue.nameFile": (p: { file: string; name: string }) =>
      `The file is named ${p.file}, but the event in it says ${p.name}.`,
    "issue.labelEmpty": "A title is needed: the automations show it.",
    "issue.shape": "The data of an event is an object: named fields.",
    "issue.file": "An event holds no file.",
    "issue.unreadable": (p: { reason: string }) => `This file does not read: ${p.reason}`,
    "refused.invalid": "This event has problems: fix them, then save.",
    "refused.unknown": (p: { name: string }) => `There is no event named ${p.name}.`,
    "refused.changed": "The file changed since I read it: I take its version or keep mine.",
    "refused.unreadable": (p: { name: string }) =>
      `The file of ${p.name} does not read, so Daive does not write over it: fix it by hand.`,
    "refused.write": (p: { reason: string }) => `Daive could not write the event: ${p.reason}`,
    "refused.authorBusy": "Claude is writing this event: wait for its turn to end before renaming.",

    // Recording one.
    "tool.list": "Reads my events",
    "tool.record": "Records an event",
    "record.unknown": (p: { name: string; names: string }) =>
      p.names === ""
        ? `“${p.name}” is not an event of this project: none is written yet (Tooling, Events).`
        : `“${p.name}” is not an event of this project. Those there are: ${p.names}.`,
    "record.notMine": (p: { name: string }) =>
      `“${p.name}” belongs to Daive or to a plugin: only events of mine (custom.…) can be recorded.`,
    "record.fields": (p: { name: string; problems: string }) =>
      `The event “${p.name}” was not recorded: ${p.problems}`,
    "record.extraField": (p: { fields: string }) =>
      p.fields === ""
        ? "The event has no such field: it takes none."
        : `The event has no such field. Its fields: ${p.fields}.`,
  },
})
